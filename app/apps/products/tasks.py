"""Фоновые задачи товаров: пересчёт скидок на группы."""

import logging

from celery import shared_task
from django.core.cache import cache
from django.db.models import Q

from . import promo
from .models import CategoryDiscount, ProductVariant

logger = logging.getLogger(__name__)


@shared_task(name="products.refresh_promos")
def refresh_promos_task(seller_id: int | None = None) -> int:
    """Пересчитать цены со скидкой группы: у одного продавца или (по расписанию) у всех, у кого скидки есть или
    были — так скидка с датой «до» снимается сама на следующий день."""
    if seller_id is not None:
        sellers = [seller_id]
    else:
        sellers = set(CategoryDiscount.objects.values_list("seller_id", flat=True)) | set(
            ProductVariant.objects.filter(~Q(promo_percent=0)).values_list("product__seller_id", flat=True)
        )
    changed = sum(promo.refresh_seller(s) for s in sellers if s)
    if changed:
        from .catalog.popular import KEY as POPULAR_KEY

        cache.delete(POPULAR_KEY)
        logger.info("Скидки групп: пересчитано %s вариантов", changed)
    return changed
