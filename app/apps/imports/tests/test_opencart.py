"""Сайт поставщика на OpenCart без выгрузки: обход разделов → товары с фото, описанием, характеристиками."""

import json
from types import SimpleNamespace

import pytest

from app.apps.imports import services
from app.apps.imports.connectors import get_connector
from app.apps.imports.connectors.opencart import parse_product
from app.apps.imports.models import ImportSource
from app.core.http import FetchError

pytestmark = pytest.mark.django_db

ROOT = "https://mebli.example.com/"


def _product_page(name, code, price, images):
    ld = {
        "@context": "https://schema.org", "@type": "Product", "name": name, "image": images,
        "description": "Шафа з двома дверцятами", "brand": {"@type": "Brand", "name": "Світ меблів"},
        "offers": {"@type": "Offer", "price": price, "priceCurrency": "UAH", "availability": "https://schema.org/InStock"},
    }
    crumbs = {"@type": "BreadcrumbList", "itemListElement": [
        {"position": 1, "item": {"name": "Головна"}}, {"position": 2, "item": {"name": "Спальні"}},
        {"position": 3, "item": {"name": "Шафи"}}, {"position": 4, "item": {"name": name}}]}
    return f"""<html><script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
    <script type="application/ld+json">{json.dumps(crumbs, ensure_ascii=False)}</script>
    <span>Код товару:</span> {code}
    <a href="{ROOT}image/cache/catalog/mebli/{code}-2-300x300.jpg" data-zoom-image="{ROOT}image/catalog/mebli/{code}-2.jpg">x</a>
    <table><tr><td>Ширина, мм</td><td>1200</td></tr><tr><td>Матеріал</td><td>ДСП</td></tr></table></html>"""


PAGES = {
    ROOT: f'<a href="{ROOT}spalni">Спальні</a> <a href="{ROOT}index.php?route=checkout/cart">Кошик</a>',
    f"{ROOT}spalni": f'<a href="{ROOT}shafa-1">Шафа</a> <a href="{ROOT}spalni?page=2">2</a> <a href="{ROOT}spalni?sort=p.price">sort</a>',
    f"{ROOT}spalni?page=2": f'<a href="{ROOT}komod-1">Комод</a>',
    f"{ROOT}shafa-1": _product_page("Шафа Б'янко 3Д", "bianco-3d", "7843", [f"{ROOT}image/catalog/mebli/bianco-3d.jpg"]),
    f"{ROOT}komod-1": _product_page("Комод Б'янко", "bianco-komod", "5120", f"{ROOT}image/catalog/mebli/komod.jpg"),
}


def test_parse_product_page():
    data = parse_product(PAGES[f"{ROOT}shafa-1"], f"{ROOT}shafa-1")
    values, params = data["values"], data["params"]
    assert values["name"] == "Шафа Б'янко 3Д" and values["sku"] == "bianco-3d" and values["price"] == "7843"
    assert values["photos"] == [f"{ROOT}image/catalog/mebli/bianco-3d.jpg", f"{ROOT}image/catalog/mebli/bianco-3d-2.jpg"]
    assert values["category"] == "Спальні / Шафи" and values["brand"] == "Світ меблів" and values["available"] is True
    assert params == {"Ширина, мм": "1200", "Матеріал": "ДСП"}
    assert parse_product(PAGES[ROOT], ROOT) is None  # не товар


def test_crawls_sections_and_pages_politely(monkeypatch, seller):
    source = ImportSource.objects.create(seller=seller, name="Світ меблів", kind="web", adapter="opencart_site", url=ROOT,
                                         options={"delay_seconds": 0})
    opened = []

    def fake_get(self, url, **kw):
        opened.append(url)
        return SimpleNamespace(content=PAGES.get(url, "<html></html>").encode())

    monkeypatch.setattr("app.apps.imports.connectors.web.SiteAdapter.get", fake_get)
    catalog = get_connector(source).fetch()
    assert sorted(i.name for i in catalog.items) == ["Комод Б'янко", "Шафа Б'янко 3Д"]
    assert not any("route=" in u or "sort=" in u for u in opened)  # корзину и сортировки не открываем


def test_same_product_in_many_sections_is_one_item(monkeypatch, seller):
    """Товар лежит в двух разделах и в ?page=1 — одна позиция по canonical, лишние адреса не открываем."""
    page = _product_page("Комод Фріда", "frida-komod", "4901", [f"{ROOT}image/catalog/mebli/frida.jpg"]).replace(
        "<html>", f'<html><head><link href="{ROOT}komod-frida" rel="canonical" /></head>'
    )
    pages = {
        ROOT: f'<a href="{ROOT}komody">Комоди</a> <a href="{ROOT}moduli">Модульні</a>',
        f"{ROOT}komody": f'<a href="{ROOT}komody/komod-frida">Комод</a> <a href="{ROOT}komody?page=2">2</a>',
        f"{ROOT}komody?page=2": f'<a href="{ROOT}komod-frida?page=1">Комод</a>',
        f"{ROOT}moduli": f'<a href="{ROOT}moduli/komod-frida">Комод</a>',
        f"{ROOT}komody/komod-frida": page,
        f"{ROOT}komod-frida?page=1": page,
        f"{ROOT}moduli/komod-frida": page,
    }
    source = ImportSource.objects.create(
        seller=seller, name="Світ меблів", kind="web", adapter="opencart_site", url=ROOT, options={"delay_seconds": 0}
    )
    opened = []

    def fake_get(self, url, **kw):
        opened.append(url)
        return SimpleNamespace(content=pages.get(url, "<html></html>").encode())

    monkeypatch.setattr("app.apps.imports.connectors.web.SiteAdapter.get", fake_get)
    catalog = get_connector(source).fetch()
    assert [(i.external_id, i.url) for i in catalog.items] == [(f"{ROOT}komod-frida", f"{ROOT}komod-frida")]
    assert sum("komod-frida" in u for u in opened) == 1  # повторы товара даже не загружаются


def test_vitals_markup_section_is_not_product_and_props_are_params():
    """vitals.ua: у раздела в разметке Product + AggregateOffer + ItemList — не товар; характеристики — additionalProperty."""
    section = {"@type": "Product", "name": "Генератори інверторні",
               "offers": {"@type": "AggregateOffer", "lowPrice": "9990", "highPrice": "89990", "priceCurrency": "UAH"}}
    items = {"@type": "ItemList", "itemListElement": [{"@type": "ListItem", "position": 1, "url": f"{ROOT}ig-35b"}]}
    page = "".join(f'<script type="application/ld+json">{json.dumps(d, ensure_ascii=False)}</script>' for d in (section, items))
    assert parse_product(f"<html>{page}</html>", f"{ROOT}generatory-inv/") is None

    product = {"@type": "Product", "name": "Генератор Vitals IG 3.5b", "brand": {"@type": "Brand", "name": "Vitals"},
               "offers": {"@type": "Offer", "price": "28590", "priceCurrency": "UAH",
                          "availability": "https://schema.org/OutOfStock"},
               "additionalProperty": [{"@type": "PropertyValue", "name": "Напруга, В", "value": "230"},
                                      {"@type": "PropertyValue", "name": "Номінальна потужність, кВт", "value": "3,5"}]}
    data = parse_product(f'<html><script type="application/ld+json">{json.dumps(product, ensure_ascii=False)}</script></html>',
                         f"{ROOT}ig-35b")
    assert data["values"]["price"] == "28590" and data["values"]["available"] is False
    assert data["params"] == {"Напруга, В": "230", "Номінальна потужність, кВт": "3,5"}


def test_sitemap_gives_products_without_archive(monkeypatch, seller):
    """vitals.ua: товары из sitemap.xml, снятые с продажи (/archiv/) и разделы не открываем."""
    sitemap = "".join(
        f"<url><loc>{ROOT}{path}</loc><priority>{priority}</priority></url>"
        for path, priority in [("", "1.0"), ("heneratory/", "0.7"), ("heneratory/ig-35", "1.0"), ("archiv/old", "1.0")]
    )
    pages = {
        f"{ROOT}sitemap.xml": sitemap,
        f"{ROOT}heneratory/ig-35": _product_page("Генератор IG 3.5b", "119305", "21990", []),
    }
    source = ImportSource.objects.create(
        seller=seller, name="Vitals", kind="web", adapter="opencart_site", url=ROOT,
        options={"delay_seconds": 0, "sitemap_url": f"{ROOT}sitemap.xml", "skip_sections": "/archiv/"},
    )
    opened = []

    def fake_get(self, url, **kw):
        opened.append(url)
        return SimpleNamespace(content=pages[url].encode())

    monkeypatch.setattr("app.apps.imports.connectors.web.SiteAdapter.get", fake_get)
    assert [i.name for i in get_connector(source).fetch().items] == ["Генератор IG 3.5b"]
    assert opened == list(pages)


def test_sitemap_with_sections_finds_new_products(monkeypatch, seller):
    """Новинки, которых ещё нет в карте сайта, берём из указанных разделов; за их пределы не ходим."""
    pages = {
        f"{ROOT}sitemap.xml": f"<url><loc>{ROOT}heneratory/ig-35</loc><priority>1.0</priority></url>",
        f"{ROOT}heneratory/ig-35": _product_page("Генератор IG 3.5b", "119305", "21990", []),
        f"{ROOT}stantsii/": f'<a href="{ROOT}stantsii/?page=2">2</a> <a href="{ROOT}heneratory/ig-35">x</a> <a href="{ROOT}about">x</a>',
        f"{ROOT}stantsii/?page=2": f'<a href="{ROOT}stantsii/psg-300">Станція</a> <a href="{ROOT}archiv/old">x</a>',
        f"{ROOT}stantsii/psg-300": _product_page("Станція PSG-300i", "230001", "8999", []),
    }
    source = ImportSource.objects.create(
        seller=seller, name="Vitals", kind="web", adapter="opencart_site", url=ROOT,
        options={"delay_seconds": 0, "sitemap_url": f"{ROOT}sitemap.xml", "start_urls": f"{ROOT}stantsii/"},
    )
    opened = []

    def fake_get(self, url, **kw):
        opened.append(url)
        return SimpleNamespace(content=pages[url].encode())

    monkeypatch.setattr("app.apps.imports.connectors.web.SiteAdapter.get", fake_get)
    assert [i.name for i in get_connector(source).fetch().items] == ["Генератор IG 3.5b", "Станція PSG-300i"]
    assert opened == list(pages)


def test_numeric_code_of_other_supplier_is_not_same_product(seller):
    """Одинаковый цифровой код у двух поставщиков — разные товары; буквенный артикул производителя — один товар."""
    first, second = (ImportSource.objects.create(seller=seller, name=name, currency="UAH") for name in ("sanwell", "Vitals"))
    for sku in ("119305", "KP2787"):
        item = first.items.create(external_id=sku, sku=sku, name=f"Товар {sku}", price=100, currency="UAH", available=True)
        services.publish_items(first, [item.pk])
        second.items.create(external_id=sku, sku=sku, name=f"Інший {sku}", price=900, currency="UAH", available=True)
    assert services.auto_link(second) == 1
    assert second.items.get(sku="KP2787").variant_id == first.items.get(sku="KP2787").variant_id
    assert second.items.get(sku="119305").variant_id is None


ZEGOR = """<html><ul class="breadcrumb mb-1"><li class="breadcrumb-item"><a href="/">Головна</a></li>
<li class="breadcrumb-item"><i class="icon"></i> <a href="/avtonomne/">Автономне енергозабезпечення</a></li>
<li class="breadcrumb-item active"><span>Зарядна станція 3.6кВт Zegor YC3600</span></li></ul>
<input type="text" name="search" placeholder="Введіть назву або код товару" class="form-control" />
<img data-src="https://zegor.ua/image/cache/catalog/menu/drill-74x74.png">
<h1 class="s-page__title">Зарядна станція 3.6кВт Zegor YC3600</h1>
<div class="p-2 text-primary">Код товару: YC3600</div>
<div id="product"><ul class="product-price"><li class="product-price__main mb-1">78 349 грн.</li></ul>
<input type="hidden" name="product_id" value="1247" /></div>
<a class="thumb" href="https://zegor.ua/image/cache/catalog/inv/YC3600-1200.jpg" title="Зарядна станція 3.6кВт Zegor YC3600">x</a>
<div class="mb-3"><p>Портативна станція <strong>LiFePO4</strong></p></div> <div class="row product-info">Доставка</div>
<div class="tab-pane" id="tab-specification"><table class="table"><tr><td>Ємність</td><td>3225.6 Вт·год</td></tr></table></div>
</html>"""


def test_page_without_schema_markup_is_product():
    found = parse_product(ZEGOR, "https://zegor.ua/zaryadna-stanciya-yc3600/")
    values = found["values"]
    assert values["name"] == "Зарядна станція 3.6кВт Zegor YC3600"
    assert values["price"] == "78349" and values["sku"] == "YC3600"
    assert values["category"] == "Автономне енергозабезпечення"
    assert values["photos"] == ["https://zegor.ua/image/cache/catalog/inv/YC3600-1200.jpg"]  # иконка меню не фото
    assert found["params"]["Ємність"] == "3225.6 Вт·год"
    assert values["description"] == "<p>Портативна станція <strong>LiFePO4</strong></p>"
    assert values["available"] is None
    # пробелы в цене, в том числе неразрывные, убираются, нули — нет
    page = ZEGOR.replace("78 349 грн.", "100 500 грн.")
    assert parse_product(page, "https://zegor.ua/x/")["values"]["price"] == "100500"


def test_section_without_buy_button_is_not_product():
    assert parse_product('<h1>Автономне енергозабезпечення</h1><span class="product-price__main">78 349 грн.</span>', ROOT) is None


def test_always_available_option(monkeypatch, seller):
    root = "https://zegor.example.com/"
    pages = {root: f'<a href="{root}yc3600/">YC3600</a>', f"{root}yc3600/": ZEGOR.replace(' active"', '"')}
    source = ImportSource.objects.create(
        seller=seller, name="Zegor", kind="web", adapter="opencart_site", url=root,
        options={"delay_seconds": 0, "always_available": "1"},
    )
    monkeypatch.setattr(
        "app.apps.imports.connectors.web.SiteAdapter.get",
        lambda self, url, **kw: SimpleNamespace(content=pages.get(url, "<html></html>").encode()),
    )
    (item,) = get_connector(source).fetch().items
    assert item.available is True


def _tired_site(monkeypatch, fail):
    """fail(адрес, номер попытки) → текст ошибки или None. Паузы не ждём, а записываем."""
    tries, waits = {}, []

    def fake_get(self, url, **kw):
        tries[url] = tries.get(url, 0) + 1
        error = fail(url, tries[url])
        if error:
            raise FetchError(error)
        return SimpleNamespace(content=PAGES.get(url, "<html></html>").encode())

    monkeypatch.setattr("app.apps.imports.connectors.web.SiteAdapter.get", fake_get)
    monkeypatch.setattr("app.apps.imports.connectors.opencart.time.sleep", waits.append)
    return tries, waits


def _site(seller, **options):
    return ImportSource.objects.create(seller=seller, name="Світ меблів", kind="web", adapter="opencart_site", url=ROOT,
                                       options={"delay_seconds": 0, **options})


def test_tired_site_is_retried_but_missing_page_is_not(monkeypatch, seller):
    tries, waits = _tired_site(
        monkeypatch,
        lambda url, n: "Сервер ответил ошибкой 503" if url.endswith("shafa-1") and n < 3
        else "Сервер ответил ошибкой 404" if url.endswith("komod-1") else None,
    )
    catalog = get_connector(_site(seller)).fetch()
    assert [i.name for i in catalog.items] == ["Шафа Б'янко 3Д"] and catalog.info["errors"] == 1
    assert tries[f"{ROOT}shafa-1"] == 3 and tries[f"{ROOT}komod-1"] == 1 and waits == [5, 30]


def test_dead_site_stops_sync_and_keeps_old_items(monkeypatch, seller):
    """Сайт замолчал посреди обхода — товары не становятся «пропавшими», в журнале ошибка."""
    source = _site(seller)
    _tired_site(monkeypatch, lambda url, n: None)
    assert services.sync_source(source).status == "done"
    assert source.items.filter(missing=False).count() == 2

    more = "".join(f'<a href="{ROOT}x-{i}">x</a>' for i in range(9))
    monkeypatch.setitem(PAGES, f"{ROOT}spalni", PAGES[f"{ROOT}spalni"] + more)
    _tired_site(monkeypatch, lambda url, n: "Сервер ответил ошибкой 429" if "/x-" in url or "komod" in url else None)
    run = services.sync_source(source)
    assert run.status == "failed" and "перестал отвечать" in run.error
    assert source.items.filter(missing=False).count() == 2


def test_cookies_do_not_pile_up(monkeypatch, seller):
    """Сайт дописывает «просмотренные товары» в cookie — каждый запрос идёт с чистого листа."""
    sent = []

    def fake_get(self, url, **kw):
        sent.append(len(self.session.cookies))
        self.session.cookies.set(f"viewed_{len(sent)}", "1")
        return SimpleNamespace(content=PAGES.get(url, "<html></html>").encode())

    monkeypatch.setattr("app.apps.imports.connectors.web.SiteAdapter.get", fake_get)
    get_connector(_site(seller)).fetch()
    assert len(sent) > 3 and set(sent) == {0}
