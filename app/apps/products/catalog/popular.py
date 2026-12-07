"""Главная магазина: что показать первым. Порядок — решение владельца (07.12.2026): резервное питание, котлы, сантехника."""

from django.db.models import F, Q

KEY, TTL = "home:popular", 600
PER_TILE = 2

# (ключ подписи на сайте, адрес раздела, категории, название товара) — название отсекает кронштейны и клапаны
TILES = (
    ("batteries", "category=akumuliatory", ("akumuliatory",), r"^(батарея акумулятор|акумулятор)"),
    ("generators", "category=heneratory", ("heneratory",), r"генератор"),
    ("stations", "category=zariadni-stantsii", ("zariadni-stantsii",), r"станці"),
    ("boilers", "category=opalennia&search=котел", ("kotly", "kotly-gazovi", "kotly-elektrychni", "kotly-tverdopalyvni"), r"котел"),
    ("radiators", "category=radiatory", ("radiatory",), r"^([а-яіїєґ]+ )?радіатори? "),
    ("plumbing", "category=santekhnika", ("zmishuvachi-kukhnia", "dushovi-systemy", "unitazy-instaliatsii"),
     r"^(змішувач|душова систем|унітаз)"),
)


def popular(products):
    """→ (плитки, товары). Только с фото и то, что можно купить сейчас; дешёвое и самое дорогое не берём."""
    buyable = Q(variants__available=True) & (Q(variants__stock__gt=F("variants__reserved")) | Q(variants__supplier_qty__gt=0))
    tiles, rows = [], []
    for key, query, slugs, name in TILES:
        found = products.filter(buyable, category__slug__in=slugs, name__iregex=name).exclude(photo="").exclude(photo=None)
        ids = list(dict.fromkeys(found.order_by("min_price", "id").values_list("pk", flat=True)))
        if not ids:
            continue
        picked = list(dict.fromkeys(ids[len(ids) * n // (PER_TILE + 1)] for n in range(1, PER_TILE + 1)))
        by_id = {p.pk: p for p in products.filter(pk__in=picked).distinct()}
        picked = [by_id[pk] for pk in picked]
        tiles.append({"key": key, "query": query, "photo": picked[0].photo.url})
        rows.append(picked)
    # по кругу: аккумулятор, генератор, станция… потом вторые товары
    return tiles, [row[n] for n in range(PER_TILE) for row in rows if len(row) > n]
