"""Виды товаров, карточки и фильтры категории, выключатель категорий, перекладка по названию."""

import pytest
from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

from app.apps.marketing.feeds import offers
from app.apps.products.catalog.kinds import kind_of
from app.apps.products.catalog.services import ensure_taxonomy
from app.apps.products.catalog.taxonomy import VERTICALS, classify
from app.apps.products.models import Brand, Category, Product, ProductVariant
from app.apps.storefronts.models import Storefront


@pytest.fixture(autouse=True)
def _no_cache():
    cache.clear()


@pytest.fixture
def leaves(db):
    return {**ensure_taxonomy(VERTICALS["plumbing"]), **ensure_taxonomy(VERTICALS["bikes"])}


def add(leaf, name, brand=None, **attributes):
    product = Product.objects.create(name=name, category=leaf)
    brand = Brand.objects.get_or_create(name=brand)[0] if brand else None
    ProductVariant.objects.create(
        product=product, variant_name=name, price=100, available=True, brand=brand, attributes=attributes
    )
    return product


@pytest.mark.parametrize(
    "name, expected",
    [
        ("F3275-19 ванна одноваж. кор. литий вилив", "zmishuvachi-vanna-dush"),
        ("B1010 ванна прямоточна 1 1/2*40, перелив", "syfony-trapy"),
        ("Душова колона з термостатичним змішувачем KOER", "dushovi-systemy"),
        ("Відро для сміття сенсорне KOER", "aksesuary-vannoi"),
        ("Йорж трійник сполучний Lexline", "fitynhy"),
        ("Змішувач для біде HAIBA", "zmishuvachi"),
        ("Змішувач для умивальника з гігієнічним душем", "zmishuvachi-umyvalnyk"),
        ("Тумба RoKO під мийку Venta", "mebli-dlia-vannoi"),
        ("Двері у нішу розсувні KOER", "dushovi-kabiny"),
        ("Хомут для врізки ПНТ 125мм", "khomuty-kriplennia"),
    ],
)
def test_name_start_decides_category(name, expected):
    assert classify(name, VERTICALS["plumbing"])[1].slug == expected


@pytest.mark.parametrize(
    "slug, name, kind",
    [
        ("dushovi-systemy", "Лійка для душу VENTA", "liiky"),
        ("dushovi-systemy", "Душова лійка WEZER", "liiky"),
        ("dushovi-systemy", "Кронштейн для лійки Zerix", "trymachi"),
        ("dushovi-systemy", "Шланг для душу KOER", "shlanhy"),
        ("dushovi-systemy", "Щось незрозуміле", "inshe"),
        ("fitynhy", "Муфта редукційна PPR", "perekhidnyky"),
        ("fitynhy", "Муфта PPR 20", "mufty"),
        ("kotly", "Котел", None),
    ],
)
def test_kind_of(slug, name, kind):
    assert kind_of(slug, name) == kind


def test_facets_and_filters(leaves):
    leaf = leaves["dushovi-systemy"]
    add(leaf, "Лійка для душу А", "Zerix", **{"Колір": "хром", "Матеріал": "ABS-пластик"})
    black = add(leaf, "Лійка для душу Б", "ZERIX змішувач", **{"Колір": "Чорний", "Матеріал виробу": "латунь CW617N"})
    add(leaf, "Кронштейн для лійки", "Zerix Premium", **{"Колір": "хром"})
    api = APIClient()

    data = api.get("/api/category/dushovi-systemy/facets/").json()
    assert [(t["type"], t["slug"], t["count"]) for t in data["tiles"]] == [("kind", "liiky", 2), ("kind", "trymachi", 1)]
    assert data["brands"][0]["count"] == 2 and len(data["brands"]) == 2  # «Zerix» и «ZERIX змішувач» — один бренд
    colors = next(a for a in data["attributes"] if a["name"] == "Колір")
    assert colors["values"] == [{"value": "Хром", "count": 2}, {"value": "Чорний", "count": 1}]

    inside = api.get("/api/category/dushovi-systemy/facets/?kind=liiky").json()
    assert inside["brands"] == [{"name": inside["brands"][0]["name"], "count": 2}]

    def names(**query):
        return {p["name"] for p in api.get("/api/products/", {"category": "dushovi-systemy", **query}).json()["results"]}

    assert names(kind="trymachi") == {"Кронштейн для лійки"}
    assert names(brand_name="zerix") == {"Лійка для душу А", "Лійка для душу Б"}
    assert names(kind="liiky", attr=["Колір:Чорний", "Матеріал:Латунь"]) == {black.name}
    assert names(attr=["Колір:Чорний", "Матеріал:Пластик"]) == set()
    assert len(names(attr="Невідома:1")) == 3


def test_section_tiles_are_child_categories(leaves):
    add(leaves["dushovi-systemy"], "Лійка для душу")
    add(leaves["vanny"], "Ванна акрилова")
    tiles = APIClient().get("/api/category/santekhnika/facets/").json()["tiles"]
    assert {(t["type"], t["slug"], t["count"]) for t in tiles} == {
        ("category", "dushovi-systemy", 1),
        ("category", "vanny", 1),
    }


def test_hidden_category_disappears_from_shop_but_not_from_client_store(leaves, django_user_model):
    helmet = add(leaves["velo-sholomy"], "Шолом")
    add(leaves["vanny"], "Ванна акрилова")
    root = Category.objects.get(slug="velosypedy-i-sport")
    api = APIClient()
    api.force_authenticate(django_user_model.objects.create_user("u@example.com", "x"))
    assert api.get("/api/manage/categories/").status_code == 403
    api.force_authenticate(django_user_model.objects.create_superuser("a@example.com", "x"))
    rows = api.get("/api/manage/categories/").json()
    assert next(r for r in rows if r["slug"] == "velo-sholomy")["count"] == 1
    assert api.patch(f"/api/manage/categories/{root.pk}/", {"hidden": True}, format="json").status_code == 200

    shop = APIClient()
    assert [p["name"] for p in shop.get("/api/products/").json()["results"]] == ["Ванна акрилова"]
    assert shop.get(f"/api/products/{helmet.slug}/").status_code == 404
    assert "velo-sholomy" not in {c["slug"] for c in shop.get("/api/category/").json()}
    assert [o.name for o in offers()] == ["Ванна акрилова"]

    Storefront.objects.create(name="Вело", slug="velo", verticals=["bikes"])
    client = shop.get("/api/products/", HTTP_X_STOREFRONT="velo").json()
    assert [p["name"] for p in client["results"]] == ["Шолом"]


def test_reclassify_moves_only_with_apply(leaves):
    product = add(leaves["radiatory"], "Відро для сміття з радіатором")
    call_command("reclassify")
    product.refresh_from_db()
    assert product.category.slug == "radiatory"
    call_command("reclassify", "--apply")
    product.refresh_from_db()
    assert product.category.slug == "aksesuary-vannoi"
