"""Карточки подкатегорий и фильтры категории (/api/category/<slug>/facets/): виды товаров, бренды, характеристики."""

import re

from django.core.cache import cache

from app.apps.storefronts.scope import scope_products

from ..models import Category, Product
from .kinds import KINDS, OTHER, kind_of

CACHE_TTL = 10 * 60
# характеристики, по которым выбирают; порядок — как на странице
FILTER_ATTRIBUTES = (
    "Різьба", "Діаметр", "Колір", "Матеріал", "Тип монтажу", "Тип виливу", "Тип керування", "Тип ручки",
    "Тип з'єднання", "Потужність", "Об'єм", "Кількість чаш (шт)", "Кількість виходів",
)  # fmt: skip
MAX_ATTRIBUTES = 5
MAX_VALUES = 24
MIN_SHARE = 0.15  # характеристика есть хотя бы у 15 % товаров — иначе фильтр прячет почти всё
ALIASES = {"Матеріал виробу": "Матеріал"}
# «Латунь CW617N нікельована» и «латунь» для выбора — одно и то же
MATERIALS = (
    (re.compile(r"нерж|aisi|sus ?30", re.I), "Нержавіюча сталь"),
    (re.compile(r"латун", re.I), "Латунь"),
    (re.compile(r"ppr|поліпропіл", re.I), "Поліпропілен"),
    (re.compile(r"abs|пластик|полімер|пвх", re.I), "Пластик"),
    (re.compile(r"порцелян|кераміка|фаянс", re.I), "Кераміка"),
)


# группа товара после бренда: «FRAP змішувач», «WEZER змішувач комплект.» → FRAP, WEZER
_BRAND_TAIL = re.compile(r"(?<=[a-z0-9&.-])\s+[а-яіїєґ].*$", re.I)


def clean_brand(name: str) -> str:
    name = name.strip()
    return _BRAND_TAIL.sub("", name) if re.match(r"[a-z]", name, re.I) else name


def brand_regex(name: str) -> str:
    """Все записи бренда: сам бренд и он же с группой товара («MIXXUS PREMIUM» — другой бренд)."""
    return rf"^\s*{re.escape(name.strip())}(\s+[а-яіїєґ].*)?\s*$"


def clean_value(name: str, value) -> str:
    text = re.sub(r"\s+", " ", str(value)).strip()
    if name == "Матеріал":
        text = next((label for rx, label in MATERIALS if rx.search(text)), text)
    return text[:1].upper() + text[1:]


def attribute_values(attributes: dict | None) -> dict[str, str]:
    """Характеристики варианта, приведённые к виду фильтра."""
    result = {}
    for key, value in (attributes or {}).items():
        name = ALIASES.get(key, key)
        if name in FILTER_ATTRIBUTES and value not in (None, "") and (name == key or name not in result):
            result[name] = clean_value(name, value)
    return result


def _rows(queryset, slug: str, *extra):
    return queryset.filter(category__slug=slug, variants__available=True).values_list("id", "name", *extra)


def ids_of_kind(queryset, slug: str, kind: str) -> set[int]:
    return {pk for pk, name in _rows(queryset, slug) if kind_of(slug, name) == kind}


def ids_with_attributes(queryset, slug: str, wanted: dict[str, str]) -> set[int]:
    """Товары, у которых есть вариант со всеми выбранными характеристиками."""
    return {
        pk
        for pk, _name, attributes in _rows(queryset, slug, "variants__attributes")
        if wanted.items() <= attribute_values(attributes).items()
    }


def parse_attributes(values: list[str]) -> dict[str, str]:
    """["Колір:Хром", …] → {"Колір": "Хром"}; незнакомые характеристики пропускаем."""
    pairs = (value.split(":", 1) for value in values if ":" in value)
    return {name: value for name, value in pairs if name in FILTER_ATTRIBUTES and value}


def _tile(kind: str, slug: str, name: str) -> dict:
    return {"type": kind, "slug": slug, "name": name, "count": 0, "photo": None}


def _photo_url(name: str | None) -> str | None:
    return Product._meta.get_field("photo").storage.url(name) if name else None


def _child_tiles(products, category: Category) -> list[dict]:
    """Направление → разделы, раздел → категории; пустые не показываем."""
    tiles, owner = {}, {}
    for child in category.children.prefetch_related("children"):
        tiles[child.pk] = _tile("category", child.slug, child.name)
        tiles[child.pk]["photo"] = child.photo.url if child.photo else None
        owner[child.pk] = child.pk
        owner.update({leaf.pk: child.pk for leaf in child.children.all()})
    for category_id, photo in products.filter(category_id__in=owner).order_by("-id").values_list("category_id", "photo"):
        tile = tiles[owner[category_id]]
        tile["count"] += 1
        tile["photo"] = tile["photo"] or _photo_url(photo)
    return list(tiles.values())


def _kind_tiles(products, category: Category) -> list[dict]:
    rules = KINDS.get(category.slug)
    if not rules:
        return []
    tiles = {slug: _tile("kind", slug, name) for slug, name, _rx in rules}
    tiles[OTHER] = _tile("kind", OTHER, "Інше")
    for name, photo in products.filter(category=category).order_by("-id").values_list("name", "photo"):
        tile = tiles[kind_of(category.slug, name)]
        tile["count"] += 1
        tile["photo"] = tile["photo"] or _photo_url(photo)
    return list(tiles.values())


def _ordered(tiles: list[dict]) -> list[dict]:
    """Крупные виды — первыми, «Інше» — последним; один вид на всю категорию карточек не стоит."""
    filled = [t for t in tiles if t["count"]]
    filled.sort(key=lambda t: (t["slug"] == OTHER or t["slug"].endswith("-inshe"), -t["count"], t["name"]))
    return filled if len(filled) > 1 else []


def _filters(products, category: Category, kind: str) -> tuple[list[dict], list[dict]]:
    leaf = not category.children.exists()
    tree = [category.pk, *category.children.values_list("pk", flat=True)]
    tree += Category.objects.filter(parent__in=tree).values_list("pk", flat=True)
    brands: dict[str, dict] = {}
    values: dict[str, dict[str, set]] = {}
    seen = set()
    fields = ("id", "name", "variants__brand__name") + (("variants__attributes",) if leaf else ())
    for pk, name, brand, *rest in products.filter(category_id__in=tree).values_list(*fields):
        if kind and kind_of(category.slug, name) != kind:
            continue
        seen.add(pk)
        if brand := clean_brand(brand or ""):
            entry = brands.setdefault(brand.lower(), {"name": brand, "ids": set()})
            entry["ids"].add(pk)
        for attribute, value in attribute_values(rest[0] if rest else None).items():
            values.setdefault(attribute, {}).setdefault(value, set()).add(pk)
    attributes = []
    for name in FILTER_ATTRIBUTES:
        found = values.get(name, {})
        if len(found) < 2 or len(set().union(*found.values())) < MIN_SHARE * len(seen):
            continue
        top = sorted(found.items(), key=lambda item: (-len(item[1]), item[0]))[:MAX_VALUES]
        attributes.append({"name": name, "values": [{"value": v, "count": len(ids)} for v, ids in top]})
    brand_list = sorted(brands.values(), key=lambda b: (-len(b["ids"]), b["name"]))
    return (
        [{"name": b["name"], "count": len(b["ids"])} for b in brand_list],
        attributes[:MAX_ATTRIBUTES],
    )


def category_facets(category: Category, storefront, kind: str = "") -> dict:
    if kind and kind != OTHER and kind not in {slug for slug, _name, _rx in KINDS.get(category.slug, ())}:
        kind = ""  # чужое значение в адресе — не плодим ключи кеша
    key = f"facets:{storefront.pk if storefront else 0}:{category.pk}:{kind}"
    if (data := cache.get(key)) is not None:
        return data
    # Exists вместо JOIN: товар с несколькими вариантами считается один раз
    products = scope_products(Product.objects.filter(variants__available=True), storefront)
    once = Product.objects.filter(pk__in=products.values("pk"))
    tiles = _child_tiles(once, category) if category.children.exists() else _kind_tiles(once, category)
    brands, attributes = _filters(products, category, kind)
    data = {"tiles": _ordered(tiles), "brands": brands, "attributes": attributes}
    cache.set(key, data, CACHE_TTL)
    return data
