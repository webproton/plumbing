from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from rest_framework.test import APIClient

from app.apps.orders.tests.factories import stock_up
from app.apps.products.models import Category, Product, ProductVariant

pytestmark = pytest.mark.django_db


@pytest.fixture
def client():
    return APIClient()


def _product(name, prices=(100,), available=True, category=None):
    product = Product.objects.create(name=name, category=category)
    for price in prices:
        ProductVariant.objects.create(product=product, price=Decimal(price), available=available)
    return product


def _results(resp):
    assert resp.status_code == 200, resp.content
    return resp.json()["results"]


def test_hidden_products_not_in_catalog(client):
    visible = _product("Смеситель")
    hidden = _product("Импорт из накладной", available=False)
    ids = {p["id"] for p in _results(client.get(reverse("products:product-list")))}
    assert visible.id in ids and hidden.id not in ids
    assert client.get(reverse("products:product-detail", args=[hidden.slug])).status_code == 404


def test_detail_shows_only_visible_variants(client):
    product = _product("Унитаз", prices=(100,))
    ProductVariant.objects.create(product=product, price=Decimal(50), available=False)
    data = client.get(reverse("products:product-detail", args=[product.slug])).json()
    assert len(data["variants"]) == 1


def test_list_price_is_min_of_visible_variants(client):
    product = _product("Ванна", prices=(300, 200))
    ProductVariant.objects.create(product=product, price=Decimal(10), available=False)
    item = next(p for p in _results(client.get(reverse("products:product-list"))) if p["id"] == product.id)
    assert Decimal(str(item["price"])) == Decimal("200")


def test_ordering_whitelist_and_unknown_value_ignored(client):
    _product("A", prices=(300,))
    _product("B", prices=(100,))
    names = [p["name"] for p in _results(client.get(reverse("products:product-list"), {"ordering": "-price"}))]
    assert names == ["A", "B"]
    # произвольное поле (например себестоимость) не принимается и не роняет запрос
    assert client.get(reverse("products:product-list"), {"ordering": "variants__cost_price"}).status_code == 200


def test_search_by_sku(client):
    product = _product("Сифон")
    variant = product.variants.get()
    ProductVariant.objects.filter(pk=variant.pk).update(code="SIF-777")
    names = [p["name"] for p in _results(client.get(reverse("products:product-list"), {"search": "sif-777"}))]
    assert names == ["Сифон"]


def test_search_glued_or_spaced(client):
    """Код пишут слитно или раздельно: «twbkt» находит «TWB KT», «ab125» — артикул «AB-12/5»."""
    _product("Змішувач TWB KT 35 хром")
    siphon = _product("Сифон")
    ProductVariant.objects.filter(product=siphon).update(code="AB-12/5")
    _product("Кран")
    find = lambda q: [p["name"] for p in _results(client.get(reverse("products:product-list"), {"search": q}))]  # noqa: E731
    for query in ("twbkt", "TWBKT", "twb-kt", "twb kt", "twb.kt 35"):
        assert find(query) == ["Змішувач TWB KT 35 хром"], query
    assert find("ab125") == ["Сифон"]
    assert find("ab 12 5") == ["Сифон"]
    assert find("zz") == []  # короткий запрос не превращается в «всё подряд»


def test_search_typo_suggestion(client):
    """Ошибся в артикуле («twb» вместо «tbw») или в слове — показываем товар и подсказку."""
    _product("Змішувач TBW-KT-35 хром")
    _product("Кран кульовий Koer")
    url = reverse("products:product-list")
    data = client.get(url, {"search": "twb"}).json()
    assert [p["name"] for p in data["results"]] == ["Змішувач TBW-KT-35 хром"] and data["suggestion"] == "tbw"
    data = client.get(url, {"search": "кран кульвий"}).json()
    assert [p["name"] for p in data["results"]] == ["Кран кульовий Koer"] and data["suggestion"] == "кран кульовий"
    assert "suggestion" not in client.get(url, {"search": "tbw"}).json()  # нашлось сразу — без подсказки
    assert client.get(url, {"search": "qqqqq"}).json()["count"] == 0


def test_search_did_you_mean_when_card_has_typo(client):
    """Опечатка в самой карточке: «змішуач» находит её одну — предлагаем частое «змішувач» ссылкой."""
    _product("Душова колона зі змішуачем")
    for n in range(6):
        _product(f"Змішувач для кухні {n}")
    data = client.get(reverse("products:product-list"), {"search": "змішуач"}).json()
    assert data["count"] == 1 and data["did_you_mean"] == "змішувач" and "suggestion" not in data


def test_variant_stock_flags(client):
    product = _product("Кран")
    variant = product.variants.get()
    data = client.get(reverse("products:product-detail", args=[product.slug])).json()
    assert data["variants"][0]["in_stock"] is False
    stock_up(variant, 3)
    data = client.get(reverse("products:product-detail", args=[product.slug])).json()
    assert data["variants"][0]["in_stock"] is True
    assert Decimal(data["variants"][0]["available_qty"]) == 3


def test_list_query_count_does_not_grow_with_products(client):
    cat = Category.objects.create(name="Смесители")
    for i in range(3):
        _product(f"P{i}", prices=(100, 200), category=cat)
    client.get(reverse("products:product-list"))  # прогрев: настройки сайта читаются раз и берутся из кэша
    with CaptureQueriesContext(connection) as small:
        client.get(reverse("products:product-list"))
    for i in range(3, 15):
        _product(f"P{i}", prices=(100, 200), category=cat)
    with CaptureQueriesContext(connection) as big:
        client.get(reverse("products:product-list"))
    assert len(big) == len(small)


def test_cyrillic_category_gets_latin_slug_and_filters(client):
    a = Category.objects.create(name="Смесители")
    b = Category.objects.create(name="Змішувачі для кухні")
    c = Category.objects.create(name="Смесители")
    assert (a.slug, b.slug, c.slug) == ("smesiteli", "zmishuvachi-dlja-kuhni", "smesiteli-2")
    _product("Grohe", category=a)
    _product("Kran", category=b)
    names = [p["name"] for p in _results(client.get(reverse("products:product-list"), {"category": "smesiteli"}))]
    assert names == ["Grohe"]


def test_ukrainian_letters_transliterated_in_slugs():
    from app.apps.products.utils.slugs import make_slug

    assert make_slug("Змішувач їжак Євро ґанок") == "zmishuvach-yizhak-yevro-ganok"


@pytest.mark.django_db
def test_long_supplier_name_fits_slug_fields():
    from app.apps.products.utils.slugs import MAX_SLUG, make_slug

    name = 'Змішувач для кухні щ ш ж ч ' * 10  # транслитерация длиннее 255
    assert len(make_slug(name)) <= MAX_SLUG and not make_slug(name).endswith("-")
    product = Product.objects.create(name=name[:255])
    variant = ProductVariant.objects.create(product=product, variant_name=name[:255], price=10)
    assert len(product.slug) <= 255 and len(variant.slug) <= 255


def test_search_like_people_type(client):
    """Покупатель ищет по-своему: по-русски, другими словами, в другом порядке — находит."""
    _product("Змішувач для кухні Koer")
    _product("Водонагрівач електричний 50 л")
    _product("Фільтр для води потрійний")
    _product("Кран кульовий 1/2 Koer")
    find = lambda q: [p["name"] for p in _results(client.get(reverse("products:product-list"), {"search": q}))]  # noqa: E731
    assert find("смеситель кухня") == ["Змішувач для кухні Koer"]
    assert find("бойлер 50") == ["Водонагрівач електричний 50 л"]
    assert find("фильтр для воды") == ["Фільтр для води потрійний"]
    assert find("кран шаровый") == ["Кран кульовий 1/2 Koer"]
    assert find("унитаз") == []


def test_popular_order_and_only_buyable(client):
    """Главная: ряд начинается с котла, потом генератор и аккумулятор; без фото, без остатка и кронштейны не берём."""
    from django.core.cache import cache

    from app.apps.products.catalog.services import ensure_taxonomy
    from app.apps.products.catalog.taxonomy import VERTICALS

    cache.clear()
    leaves = {**ensure_taxonomy(VERTICALS["power"]), **ensure_taxonomy(VERTICALS["plumbing"])}

    def add(name, slug, price=1000, photo="p.jpg", qty=5):
        product = Product.objects.create(name=name, category=leaves[slug], photo=photo)
        ProductVariant.objects.create(product=product, price=price, available=True, supplier_qty=qty)

    add("Електричний котел 9 кВт", "kotly")
    add("Клапан антиконденсаційний", "kotly", 10)
    add("Генератор бензиновий 3 кВт", "heneratory")
    add("Генератор без фото", "heneratory", photo="")
    add("Генератор, якого немає", "heneratory", qty=None)
    add("Батарея акумуляторна 100 А·год", "akumuliatory")
    data = client.get("/api/popular/").json()
    assert [tile["key"] for tile in data["tiles"]] == ["batteries", "generators", "boilers"]
    assert [p["name"] for p in data["products"]] == [
        "Електричний котел 9 кВт", "Генератор бензиновий 3 кВт", "Батарея акумуляторна 100 А·год",
    ]
    for n in range(8):
        add(f"Змішувач {n}", "zmishuvachi-kukhnia", 1000 + n)
    cache.clear()
    names = [p["name"] for p in client.get("/api/popular/").json()["products"]]
    assert len(names) == 5 and [n.split()[0] for n in names] == ["Електричний", "Змішувач", "Генератор", "Батарея", "Змішувач"]
    # новинки: только с фото и по одной из категории
    new = client.get("/api/new_products/").json()
    new = [p["name"] for p in (new["results"] if isinstance(new, dict) else new)]
    assert new[0] == "Змішувач 7" and len(new) == 4 and "Генератор без фото" not in new
