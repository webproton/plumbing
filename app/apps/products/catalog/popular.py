"""Главная магазина: что показать первым. Вид согласован с владельцем 07.12.2026: котлы, зарядные станции, сантехника."""

from django.db.models import F, Q

from app.apps.products.models import all_in_stock

KEY, TTL = "home:popular", 600
PER_TILE = 2
IN_ROW = 6
# один ряд «Популярні товари»; чего нет в наличии — заменяют вторые товары других разделов
ROW = ("boilers", "stations", "plumbing", "generators", "batteries", "plumbing")

# (ключ подписи на сайте, адрес раздела, категории, название товара) — название отсекает кронштейны и клапаны
TILES = (
    ("batteries", "category=akumuliatory", ("akumuliatory",), r"^(батарея акумулятор|акумулятор)"),
    ("generators", "category=heneratory", ("heneratory",), r"генератор"),
    ("stations", "category=zariadni-stantsii", ("zariadni-stantsii",), r"станці"),
    ("boilers", "category=kotly-opalennia", ("kotly", "kotly-gazovi", "kotly-elektrychni", "kotly-tverdopalyvni"), r"котел"),
    ("radiators", "category=radiatory", ("radiatory",), r"^([а-яіїєґ]+ )?радіатори? "),
    ("plumbing", "category=santekhnika", ("zmishuvachi-kukhnia", "dushovi-systemy", "unitazy-instaliatsii"),
     r"^(змішувач|душова систем|унітаз)"),
)


def popular(products):
    """→ (плитки, товары). Только с фото и то, что можно купить сейчас; дешёвое и самое дорогое не берём."""
    buyable = Q(variants__available=True)
    if not all_in_stock():
        buyable &= Q(variants__stock__gt=F("variants__reserved")) | Q(variants__supplier_qty__gt=0)
    tiles, rows = [], {}
    for key, query, slugs, name in TILES:
        found = products.filter(buyable, category__slug__in=slugs, name__iregex=name).exclude(photo="").exclude(photo=None)
        ids = list(dict.fromkeys(found.order_by("min_price", "id").values_list("pk", flat=True)))
        if not ids:
            continue
        picked = list(dict.fromkeys(ids[len(ids) * n // (PER_TILE + 1)] for n in range(1, PER_TILE + 1)))
        by_id = {p.pk: p for p in products.filter(pk__in=picked).distinct()}
        picked = [by_id[pk] for pk in picked]
        tiles.append({"key": key, "query": query, "photo": picked[0].photo.url})
        rows[key] = picked
    row = [rows[key].pop(0) for key in ROW if rows.get(key)]
    return tiles, (row + [product for rest in rows.values() for product in rest])[:IN_ROW]


def fresh(products):
    """«Новинки»: последние товары с фото, по одному из категории — иначе после загрузки прайса шесть одинаковых щитков."""
    recent = products.exclude(photo="").exclude(photo=None).order_by("-id").values_list("pk", "category_id")
    by_category: dict = {}
    for pk, category in recent[:1000]:
        by_category.setdefault(category, pk)
    return products.filter(pk__in=list(by_category.values())[:IN_ROW]).order_by("-id")
