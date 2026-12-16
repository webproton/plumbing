"""
Публичный сайт поставщика на OpenCart (svit-mebliv.in.ua и подобные): каталог без выгрузки — обходим разделы.

Поставщик дал ссылку на сайт как каталог (цены дилера — отдельным прайсом): адаптер проходит от главной по
разделам и их страницам (?page=N), страница с разметкой schema.org Product — товар. Берём название, код товару,
описание, все фото, характеристики (вкладка «Характеристики»), цену, бренд, раздел (хлебные крошки).
Вежливо: пауза между запросами (0,5 с), не больше max_pages страниц и max_products товаров за синхронизацию,
служебные адреса (корзина, сравнение, сортировка, фильтры) не открываем — как велит robots.txt сайта.
"""

import html
import json
import re
import time
from urllib.parse import urljoin, urlsplit

from django.utils.translation import gettext as _
from django.utils.translation import gettext_lazy

from app.core.http import FetchError

from ..formats import build_item
from .base import ConnectorError, FetchedCatalog
from .web import SiteAdapter, register

SKIP = re.compile(
    r"(route=|/image/|\.(?:jpe?g|png|webp|gif|svg|pdf|css|js|ico)(?:$|\?)|[?&](?:sort|order|limit|filter_\w+|search|tag)=|"
    r"/(?:cart|checkout|account|login|wishlist|compare|contact|blog|information|specials?)\b|#)",
    re.IGNORECASE,
)
LINK = re.compile(r"""href\s*=\s*["']([^"'#]+)["']""", re.IGNORECASE)
JSONLD = re.compile(r"""<script[^>]+application/ld\+json[^>]*>(.*?)</script>""", re.IGNORECASE | re.DOTALL)
ITEM_LIST = re.compile(r"""["']@type["']\s*:\s*["']ItemList["']""")
# «Код товару:</span> <span>bianco …</span>» — между подписью и значением любые теги
CODE = re.compile(r"(?:Код товару|Код товара|Артикул|Модель)\s*:?\s*(?:<[^>]+>\s*)*([^<\n]{1,100})", re.IGNORECASE)
SPEC_ROW = re.compile(r"<tr[^>]*>\s*<td[^>]*>(.*?)</td>\s*<td[^>]*>(.*?)</td>\s*</tr>", re.IGNORECASE | re.DOTALL)
# характеристики блоками: <div class="…attribut…-list-item"><div>Корпус</div><div>ДСП</div></div>
SPEC_DIV = re.compile(
    r"""class=["'][^"']*attribut\w*-list-item[^"']*["'][^>]*>\s*<div[^>]*>(.*?)</div>\s*<div[^>]*>(.*?)</div>""",
    re.IGNORECASE | re.DOTALL,
)
DESCRIPTION = re.compile(
    r"""id=["'](?:product_description|tab-description|product-description)["'][^>]*>(.*?)(?=<div[^>]+class=["'][^"']*tab-pane|$)""",
    re.IGNORECASE | re.DOTALL,
)
BIG_IMAGE = re.compile(
    r"""(?:href|data-(?:zoom-)?image|data-large|data-src)\s*=\s*["']([^"']+/image/(?:cache/)?catalog/[^"']+\.(?:jpe?g|png|webp))["']""",
    re.IGNORECASE,
)
TAG = re.compile(r"<[^>]+>")
# сайт без разметки schema.org (zegor.ua): товар — страница с кнопкой «Купити» (поле product_id) и заголовком h1
PRODUCT_FORM = re.compile(r"""name=["']product_id["']""", re.IGNORECASE)
H1 = re.compile(r"<h1[^>]*>(.*?)</h1>", re.IGNORECASE | re.DOTALL)
PRICE_HTML = re.compile(
    r"""class=["'][^"']*(?:product-price__main|price-new|product-price)[^"']*["'][^>]*>\s*(?:<[^>]+>\s*)*([\d\s.,]+)""",
    re.IGNORECASE,
)
# фото товара — ссылки галереи с подписью-названием (иконки меню data-src не берём)
GALLERY = re.compile(
    r"""<a[^>]+href=["']([^"']+/image/(?:cache/)?catalog/[^"']+\.(?:jpe?g|png|webp))["'][^>]*title=["']([^"']*)["']""",
    re.IGNORECASE,
)
# описание сразу после блока покупки, перед «Доставка / Оплата» (zegor.ua)
DESCRIPTION_HTML = re.compile(
    r"""<div[^>]+class=["']mb-3["'][^>]*>(.*?)</div>\s*<div[^>]+class=["'][^"']*product-info""", re.IGNORECASE | re.DOTALL
)
CRUMB = re.compile(r"""<li[^>]+class=["'][^"']*breadcrumb-item[^"']*["'][^>]*>(.*?)</li>""", re.IGNORECASE | re.DOTALL)
SITEMAP_URL = re.compile(r"<url>(.*?)</url>", re.DOTALL)
SITEMAP_LOC = re.compile(r"<loc>\s*([^<]+?)\s*</loc>")
# один товар сайт показывает по многим адресам (в каждом разделе, с ?page=1) — главный адрес в canonical
CANONICAL = re.compile(
    r"""<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']|<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']""",
    re.IGNORECASE,
)


# сайт временно не отвечает: ждём и повторяем; не ожил — прекращаем обход, иначе неполный каталог
# пометит остальные товары как пропавшие у поставщика
RETRY_WAITS = (5, 30, 90)
MAX_FAILS_IN_ROW = 5
GONE = re.compile(r"\b(?:404|410)\b")


def _text(fragment: str) -> str:
    return " ".join(html.unescape(TAG.sub(" ", fragment or "")).split())


def _products_from_jsonld(page: str) -> list[dict]:
    found = []
    for raw in JSONLD.findall(page):
        try:
            data = json.loads(html.unescape(raw.strip()))
        except ValueError:
            continue
        nodes = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
        found += [n for n in nodes if isinstance(n, dict) and n.get("@type") in ("Product", ["Product"])]
    return found


def _breadcrumbs(page: str) -> list[str]:
    for raw in JSONLD.findall(page):
        try:
            data = json.loads(html.unescape(raw.strip()))
        except ValueError:
            continue
        if isinstance(data, dict) and data.get("@type") == "BreadcrumbList":
            items = sorted(data.get("itemListElement", []), key=lambda i: i.get("position", 0))
            return [str((i.get("item") or {}).get("name") or i.get("name") or "") for i in items]
    return [_text(c) for c in CRUMB.findall(page)]


def _as_list(value) -> list:
    if not value:
        return []
    return value if isinstance(value, list) else [value]


def _large(url: str) -> str:
    """Миниатюра OpenCart (image/cache/catalog/…-300x300.jpg) → оригинал image/catalog/….jpg."""
    url = url.replace("/image/cache/catalog/", "/image/catalog/")
    return re.sub(r"-\d{2,4}x\d{2,4}(\.\w+)$", r"\1", url)


def canonical_url(page: str, url: str) -> str:
    """Главный адрес товара: canonical страницы, иначе адрес без ?page= и прочих параметров."""
    match = CANONICAL.search(page)
    found = html.unescape(match.group(1) or match.group(2)) if match else ""
    return urljoin(url, found) if found else url.split("?")[0]


def _last_segment(url: str) -> str:
    return urlsplit(url).path.rstrip("/").rsplit("/", 1)[-1]


def _product_from_html(page: str) -> list[dict]:
    """Нет разметки schema.org: название из h1, цена из блока цены. Без кнопки покупки — не товар (раздел)."""
    title = H1.search(page)
    if not PRODUCT_FORM.search(page) or not title or not _text(title.group(1)):
        return []
    price = PRICE_HTML.search(page)
    amount = re.sub(r"\s", "", price.group(1)).replace(",", ".").strip(".") if price else ""
    name = _text(title.group(1))
    photos = [href for href, caption in GALLERY.findall(page) if _text(caption) == name]
    description = DESCRIPTION_HTML.search(page)
    return [{
        "name": name, "offers": {"price": amount or None, "priceCurrency": "UAH"}, "image": photos, "html": True,
        "description": description.group(1).strip() if description else "",
    }]


def parse_product(page: str, url: str) -> dict | None:
    """Страница товара → значения для build_item (+ характеристики). None — не товар."""
    products = _products_from_jsonld(page) or _product_from_html(page)
    if not products:
        return None
    url = canonical_url(page, url)
    product = products[0]
    offers = _as_list(product.get("offers"))
    offer = offers[0] if offers and isinstance(offers[0], dict) else {}
    if offer.get("@type") == "AggregateOffer" and ITEM_LIST.search(page):
        return None  # страница раздела: «товар» из разметки — это список с диапазоном цен (vitals.ua)
    photos = []
    from_html = product.get("html", False)  # без разметки: только фото галереи, описание — из блока товара
    for image in [*_as_list(product.get("image")), *([] if from_html else BIG_IMAGE.findall(page))]:
        # фото галереи уже крупные (…-1200.jpg из кэша): оригинал без кэша у такого сайта — 404 или 2–3 МБ
        full = urljoin(url, str(image) if from_html else _large(str(image)))
        if full not in photos and "/catalog/" in full and "logo" not in full.lower() and "icon" not in full.lower():
            photos.append(full)
    # «код товару» бывает и в подсказке поиска (placeholder="…код товару" class=…) — такое не код
    code = next((m for m in CODE.finditer(page) if not re.search(r"[\"=]", m.group(1))), None)
    description = None if from_html else DESCRIPTION.search(page)
    brand = product.get("brand")
    crumbs = [c for c in _breadcrumbs(page) if c][1:-1]  # без «Головна» и самого товара
    availability = str(offer.get("availability") or "")
    params = {}
    for name, value in [*SPEC_ROW.findall(page), *SPEC_DIV.findall(page)]:
        name, value = _text(name), _text(value)
        if name and value and len(name) < 120 and name.lower() not in ("код товару", "код товара"):
            params.setdefault(name, value)
    for prop in _as_list(product.get("additionalProperty")):  # характеристики в разметке (vitals.ua)
        if isinstance(prop, dict):
            name, value = _text(str(prop.get("name") or "")), _text(str(prop.get("value") or ""))
            if name and value and len(name) < 120:
                params.setdefault(name, value)
    values = {
        "external_id": url,
        "sku": (_text(code.group(1)) if code else "")
        or str(product.get("model") or product.get("sku") or product.get("mpn") or ""),
        "name": _text(str(product.get("name") or "")),
        "brand": (brand.get("name") if isinstance(brand, dict) else str(brand or "")),
        # «Комоди, Комоди, Фріда …» — первый раздел
        "category": " / ".join(crumbs[-2:]) if crumbs else str(product.get("category") or "").split(",")[0].strip(),
        # вкладка «Опис» полнее, чем описание в разметке
        "description": (description.group(1)[:30000] if description else str(product.get("html") and product["description"] or ""))
        or html.unescape(str(product.get("description") or "")),
        "url": url,
        "price": offer.get("price"),
        "currency": offer.get("priceCurrency") or "UAH",
        "available": ("InStock" in availability) if availability else None,
        "photos": photos,
    }
    return {"values": values, "params": params}


@register
class OpencartSiteAdapter(SiteAdapter):
    code = "opencart_site"
    needs_login = False
    title = gettext_lazy("Публичный сайт на OpenCart (каталог без выгрузки)")
    description = gettext_lazy(
        "Обходит разделы сайта поставщика и забирает товары: название, код, описание, все фото, характеристики, цену. "
        "Ссылка источника — главная страница сайта."
    )
    option_fields = {
        "sitemap_url": gettext_lazy("Карта сайта (sitemap.xml) — брать товары из неё; новинки, которых там нет, — из разделов ниже"),
        "skip_sections": gettext_lazy("Пропускать адреса, где есть (по одному в строке), например /archiv/"),
        "start_urls": gettext_lazy("Разделы, с которых начать (по одному в строке; пусто — с главной)"),
        "max_products": gettext_lazy("Максимум товаров за синхронизацию (по умолчанию 3000)"),
        "delay_seconds": gettext_lazy("Пауза между запросами, сек (по умолчанию 0,5)"),
        "always_available": gettext_lazy(
            "Считать все товары в наличии (под заказ), даже если сайт пишет «нет» — сайт поставщика не всегда обновляют: 1 — да"
        ),
    }

    def login(self) -> None:  # сайт открытый
        return None

    def _page(self, url: str) -> str:
        for wait in (*RETRY_WAITS, None):
            # cookie «просмотренные товары» растёт с каждой страницей: у zegor.ua после ~400 товаров запрос
            # становился слишком большим (ошибка 400). Вход на сайт не нужен — ходим без cookie
            self.session.cookies.clear()
            try:
                return self.get(url).content.decode("utf-8", errors="replace")
            except FetchError as exc:
                if wait is None or GONE.search(str(exc)):
                    raise
                time.sleep(wait)
        raise AssertionError("unreachable")

    def _lines(self, name: str) -> list[str]:
        return [line.strip() for line in str(self.option(name, "") or "").splitlines() if line.strip()]

    def _sitemap_products(self, sitemap: str, host: str) -> list[str]:
        """Адреса товаров из карты сайта: у OpenCart товар — priority 1.0, разделы и статьи ниже. Главную не берём."""
        found = []
        for block in SITEMAP_URL.findall(self._page(sitemap)):
            loc = SITEMAP_LOC.search(block)
            url = html.unescape(loc.group(1)) if loc else ""
            parts = urlsplit(url)
            if "<priority>1.0" in block and parts.netloc == host and parts.path.strip("/"):
                found.append(url)
        if not found:
            raise ConnectorError(_("В карте сайта нет товаров — проверьте ссылку на sitemap.xml"))
        return found

    def catalog(self) -> FetchedCatalog:
        root = self.source.url
        if not root:
            raise ConnectorError(_("Укажите ссылку на главную страницу сайта поставщика"))
        host = urlsplit(root).netloc
        skip = self._lines("skip_sections")
        sitemap = str(self.option("sitemap_url", "") or "").strip()
        # карта сайта отстаёт (vitals.ua: без новинок) — вместе с ней обходим указанные разделы, но не дальше них
        sections = [urljoin(root, u) for u in self._lines("start_urls")] if sitemap else []
        starts = [*self._sitemap_products(sitemap, host), *sections] if sitemap else self._lines("start_urls") or [root]
        starts = [u for u in starts if not any(part in u for part in skip)]
        max_products = int(self.option("max_products", 3000) or 3000)
        max_pages = max(max_products * 3, 300)
        delay = float(self.option("delay_seconds", 0.5) or 0)
        always_available = str(self.option("always_available", "") or "").strip().lower() in ("1", "true", "так", "да", "yes")
        queue, seen, items, errors = [urljoin(root, u) for u in starts], set(), [], 0
        menu: set[str] = set()  # ссылки, которые есть на каждой странице (меню) — обходим в последнюю очередь
        products: set[str] = set()  # главные адреса найденных товаров
        product_slugs: set[str] = set()  # их последние части: /раздел/товар и /товар?page=1 — тот же товар
        duplicates = fails_in_row = 0
        while queue and len(seen) < max_pages and len(items) < max_products:
            url = queue.pop(0).split("#")[0]
            if url in seen or _last_segment(url) in product_slugs:
                continue
            seen.add(url)
            try:
                page = self._page(url)
            except Exception as exc:  # noqa: BLE001 — одна битая страница не останавливает обход
                errors += 1
                fails_in_row = 0 if GONE.search(str(exc)) else fails_in_row + 1
                if fails_in_row >= MAX_FAILS_IN_ROW:
                    raise ConnectorError(
                        _("Сайт перестал отвечать после {n} страниц — товары не изменены, попробуйте позже").format(
                            n=len(seen) - errors
                        )
                    ) from exc
                continue
            fails_in_row = 0
            if delay:
                time.sleep(delay)
            product = parse_product(page, url)
            if product:
                key = product["values"]["external_id"]
                product_slugs.add(_last_segment(key))
                if key in products:
                    duplicates += 1
                    continue
                products.add(key)
                if always_available:
                    product["values"]["available"] = True
                item = build_item(product["values"], product["params"])
                if item:
                    items.append(item)
                continue
            if sitemap and not any(url.startswith(s) for s in sections):
                continue  # по ссылкам ходим только внутри указанных разделов
            links = []
            for href in LINK.findall(page):
                link = urljoin(url, html.unescape(href)).split("#")[0]
                if (
                    urlsplit(link).netloc == host
                    and link not in seen
                    and not SKIP.search(link)
                    and link not in links
                    and not any(part in link for part in skip)
                    and _last_segment(link) not in product_slugs
                    and (not sitemap or any(link.startswith(s) for s in sections))
                ):
                    links.append(link)
            if sitemap:
                queue[:0] = links
            elif not menu:
                menu = set(links)  # первая страница: её ссылки — общее меню сайта
                queue.extend(links)
            else:
                # новое на этой странице (товары раздела, ?page=2) — сразу, меню — в конец
                fresh = [link for link in links if link not in menu]
                queue[:0] = fresh
                queue.extend(link for link in links if link in menu)
        if not items:
            raise ConnectorError(_("На сайте не найдено ни одного товара — проверьте ссылку на сайт"))
        return FetchedCatalog(
            items, {"format": "opencart", "pages": len(seen), "errors": errors, "duplicates": duplicates}
        )
