"""Скидки на группы товаров (CategoryDiscount).

Скидка «вшивается» в цену варианта: price — уже со скидкой, original_price — зачёркнутая, discount — %.
Так её видят все: карточка, корзина, заказ, фиды Google/Prom. Цена до скидки лежит в promo_base_*,
поэтому скидку можно снять или поменять без потерь, а синхронизация прайса пересчитывает её поверх новой цены.
Если у товара своя скидка больше (акция поставщика) — оставляем её.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Q
from django.utils import timezone

from .models import Category, CategoryDiscount, ProductVariant
from .services import discount_fields

PROMO_FIELDS = ("price", "original_price", "discount", "promo_percent", "promo_base_price", "promo_base_original")


def today():
    return timezone.localdate()


def active_discounts(seller_id=None):
    qs = CategoryDiscount.objects.filter(Q(until__isnull=True) | Q(until__gte=today()))
    return qs.filter(seller_id=seller_id) if seller_id is not None else qs


class Resolver:
    """Какой % действует на категорию продавца: своя строка или ближайшего родителя (0 — «без скидки»)."""

    def __init__(self):
        self._parents = None
        self._own: dict[int, dict[int, int]] = {}
        self._memo: dict[tuple[int, int], int] = {}

    def percent(self, seller_id, category_id) -> int:
        if not seller_id or not category_id:
            return 0
        key = (seller_id, category_id)
        if key not in self._memo:
            if self._parents is None:
                self._parents = dict(Category.objects.values_list("id", "parent_id"))
            if seller_id not in self._own:
                self._own[seller_id] = dict(active_discounts(seller_id).values_list("category_id", "percent"))
            own, cat, seen = self._own[seller_id], category_id, set()
            while cat is not None and cat not in own and cat not in seen:
                seen.add(cat)
                cat = self._parents.get(cat)
            self._memo[key] = own.get(cat, 0) if cat is not None else 0
        return self._memo[key]

    def for_variant(self, variant) -> int:
        product = variant.product
        return self.percent(product.seller_id, product.category_id)


def promo_price(base: Decimal, percent: int) -> Decimal:
    return (Decimal(base) * (100 - percent) / 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP)


def fields_for(base_price, base_original, percent: int) -> dict:
    """Поля цены варианта: base_* — цена и зачёркнутая цена без скидки категории."""
    if base_price is None:
        return {"promo_percent": 0, "promo_base_price": None, "promo_base_original": None}
    regular = discount_fields(Decimal(base_price), Decimal(base_original) if base_original is not None else None)
    if not percent or regular["discount"] >= percent:
        return {**regular, "promo_percent": 0, "promo_base_price": None, "promo_base_original": None}
    # −N % от зачёркнутой цены (не «скидка на скидку»): покупатель видит ровно N %
    original = regular["original_price"] or regular["price"]
    return {
        **discount_fields(min(regular["price"], promo_price(original, percent)), original),
        "promo_percent": percent,
        "promo_base_price": regular["price"],
        "promo_base_original": regular["original_price"],
    }


def base_of(variant) -> tuple:
    """Цена без скидки категории (то, что задал продавец или прайс)."""
    if variant.promo_percent:
        return variant.promo_base_price, variant.promo_base_original
    return variant.price, variant.original_price if variant.discount else None


def changed_fields(variant, fields: dict) -> dict:
    def same(a, b):
        if a is None or b is None:
            return a is b
        return Decimal(a) == Decimal(b)

    return {k: v for k, v in fields.items() if not same(getattr(variant, k), v)}


def refresh(variants, resolver: Resolver | None = None) -> int:
    """Пересчитать скидку категории у вариантов (после смены скидок или ручной цены). Возвращает число изменённых."""
    resolver = resolver or Resolver()
    changed = 0
    for variant in variants:
        fields = changed_fields(variant, fields_for(*base_of(variant), resolver.for_variant(variant)))
        if fields:
            ProductVariant.objects.filter(pk=variant.pk).update(**fields)
            for key, value in fields.items():
                setattr(variant, key, value)
            changed += 1
    return changed


def refresh_seller(seller_id) -> int:
    """Все варианты продавца: у кого скидка должна быть или уже есть."""
    qs = ProductVariant.objects.filter(product__seller_id=seller_id).select_related("product")
    return refresh(qs.iterator(chunk_size=500))
