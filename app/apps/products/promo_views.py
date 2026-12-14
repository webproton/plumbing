"""Скидки на группы товаров: кабинет (manage/discounts/) и сайт (promos/)."""

from datetime import date

from django.db import transaction
from django.db.models import Count
from django.utils.translation import gettext as _
from rest_framework import permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from app.apps.storefronts.resolve import current
from app.apps.storefronts.scope import hidden_category_ids
from app.apps.warehouse.permissions import IsWarehouseStaff, get_active_seller
from app.core.tasks import enqueue

from . import promo
from .models import Category, CategoryDiscount, Product

MAX_PERCENT = 90


class DiscountRowSerializer(serializers.Serializer):
    category = serializers.IntegerField()
    percent = serializers.IntegerField(min_value=0, max_value=MAX_PERCENT)
    until = serializers.DateField(required=False, allow_null=True)


class ManageDiscountsView(APIView):
    """GET — группы товаров продавца (с числом товаров) и его скидки; PUT {discounts: [...]} — заменить все скидки.
    Строка без % у подкатегории не нужна: она берёт скидку родителя. 0 % — «здесь без скидки»."""

    permission_classes = [IsWarehouseStaff]

    def _seller(self, request):
        seller = get_active_seller(request.user)
        if seller is None:
            raise ValidationError({"detail": _("Скидки задаёт продавец — войдите как продавец")})
        return seller

    def get(self, request):
        seller = self._seller(request)
        parents = dict(Category.objects.values_list("id", "parent_id"))
        own = dict(
            Product.objects.filter(seller=seller, variants__available=True)
            .values("category_id")
            .annotate(n=Count("id", distinct=True))
            .values_list("category_id", "n")
        )
        totals: dict[int, int] = {}
        for cat, n in own.items():
            seen = set()
            while cat is not None and cat not in seen:
                seen.add(cat)
                totals[cat] = totals.get(cat, 0) + n
                cat = parents.get(cat)
        rows = CategoryDiscount.objects.filter(seller=seller)
        ids = set(totals) | set(rows.values_list("category_id", flat=True))
        categories = [
            {"id": c.pk, "name": c.name, "slug": c.slug, "parent": c.parent_id, "count": totals.get(c.pk, 0)}
            for c in Category.objects.filter(pk__in=ids).order_by("name")
        ]
        return Response(
            {
                "categories": categories,
                "discounts": [
                    {"category": r.category_id, "percent": r.percent, "until": r.until} for r in rows.order_by("id")
                ],
                "today": promo.today(),
            }
        )

    def put(self, request):
        seller = self._seller(request)
        rows = DiscountRowSerializer(data=request.data.get("discounts", []), many=True)
        rows.is_valid(raise_exception=True)
        wanted = {r["category"]: r for r in rows.validated_data}
        known = set(Category.objects.filter(pk__in=wanted).values_list("pk", flat=True))
        if set(wanted) - known:
            raise ValidationError({"discounts": _("Нет такой категории")})
        with transaction.atomic():
            CategoryDiscount.objects.filter(seller=seller).exclude(category_id__in=wanted).delete()
            for cat, r in wanted.items():
                CategoryDiscount.objects.update_or_create(
                    seller=seller, category_id=cat, defaults={"percent": r["percent"], "until": r.get("until")}
                )
            transaction.on_commit(lambda: _refresh_later(seller.pk))
        return self.get(request)


def _refresh_later(seller_id):
    from .tasks import refresh_promos_task

    enqueue(refresh_promos_task, seller_id, run_inline_on_failure=True)  # нет брокера — посчитаем сразу


class PromosView(APIView):
    """Для сайта: какие группы сейчас со скидкой (полоса над товарами, пометки в меню)."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        storefront = current(request)
        qs = promo.active_discounts().filter(percent__gt=0).select_related("category")
        if storefront:
            seller_ids = [s.pk for s in storefront.sellers.all()]
            if seller_ids:
                qs = qs.filter(seller_id__in=seller_ids)
        else:
            qs = qs.exclude(category_id__in=hidden_category_ids())
        best: dict[str, dict] = {}
        for r in qs:
            slug = r.category.slug
            if slug and (slug not in best or r.percent > best[slug]["percent"]):
                best[slug] = {"slug": slug, "name": r.category.name, "percent": r.percent, "until": _iso(r.until)}
        return Response(sorted(best.values(), key=lambda p: (-p["percent"], p["name"])))


def _iso(value: date | None):
    return value.isoformat() if value else None
