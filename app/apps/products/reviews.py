"""Отзывы о товарах: сайт (products/<slug>/reviews/) и подтверждение в кабинете (manage/reviews/).

Отзыв попадает на сайт только после подтверждения продавцом. Оценка товара (Product.rating, reviews_count)
считается по подтверждённым и пересчитывается при каждом изменении отзыва.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Avg, Count
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework import mixins, permissions, serializers, status, viewsets
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from app.apps.storefronts.resolve import current
from app.apps.storefronts.scope import scope_products
from app.apps.warehouse.permissions import IsWarehouseStaff, get_active_seller
from app.core.tasks import enqueue

from .models import Product, ProductReview


def refresh_rating(product_id: int) -> None:
    stats = ProductReview.objects.filter(product_id=product_id, status=ProductReview.APPROVED).aggregate(
        avg=Avg("rating"), n=Count("id")
    )
    avg = stats["avg"]
    Product.objects.filter(pk=product_id).update(
        rating=Decimal(str(avg)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if avg is not None else None,
        reviews_count=stats["n"],
    )


@receiver([post_save, post_delete], sender=ProductReview, dispatch_uid="products.review_rating")
def _review_changed(sender, instance, **kwargs):
    refresh_rating(instance.product_id)


def has_bought(user, product) -> bool:
    if not user.is_authenticated:
        return False
    from app.apps.orders.models import OrderItem

    return OrderItem.objects.filter(order__customer=user, variant__product=product).exists()


class ReviewPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 50


class ReviewSerializer(serializers.ModelSerializer):
    """Подтверждённый отзыв на сайте — без почты и прочих данных покупателя."""

    class Meta:
        model = ProductReview
        fields = ["id", "name", "rating", "text", "bought", "reply", "created"]
        read_only_fields = fields


class NewReviewSerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=60, trim_whitespace=True)
    rating = serializers.IntegerField(min_value=1, max_value=5)
    text = serializers.CharField(max_length=2000, required=False, allow_blank=True, trim_whitespace=True)
    # ловушка для роботов: поле скрыто от людей, заполнил — отзыв молча не сохраняем
    website = serializers.CharField(required=False, allow_blank=True, write_only=True)

    class Meta:
        model = ProductReview
        fields = ["name", "rating", "text", "website"]


class ProductReviewsView(APIView):
    """GET — подтверждённые отзывы и сколько каких оценок; POST {name, rating, text} — новый, ждёт подтверждения."""

    permission_classes = [permissions.AllowAny]

    def _product(self, request, slug):
        products = Product.objects.filter(variants__available=True).distinct()
        return get_object_or_404(scope_products(products, current(request)), slug=slug)

    def get(self, request, slug):
        product = self._product(request, slug)
        approved = product.reviews.filter(status=ProductReview.APPROVED)
        stars = dict(approved.order_by().values("rating").annotate(n=Count("id")).values_list("rating", "n"))
        paginator = ReviewPagination()
        page = paginator.paginate_queryset(approved, request)
        response = paginator.get_paginated_response(ReviewSerializer(page, many=True).data)
        response.data["rating"] = product.rating
        response.data["stars"] = {str(n): stars.get(n, 0) for n in range(5, 0, -1)}
        return response

    @method_decorator(ratelimit(key="ip", rate="10/h", block=True))
    def post(self, request, slug):
        product = self._product(request, slug)
        serializer = NewReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.pop("website", ""):
            return Response({"status": ProductReview.PENDING}, status=status.HTTP_201_CREATED)
        review = serializer.save(
            product=product,
            user=request.user if request.user.is_authenticated else None,
            bought=has_bought(request.user, product),
        )
        from .tasks import notify_review_task

        enqueue(notify_review_task, review.pk, run_inline_on_failure=True)
        return Response({"status": review.status}, status=status.HTTP_201_CREATED)


class ManageReviewSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_slug = serializers.CharField(source="product.slug", read_only=True)

    class Meta:
        model = ProductReview
        fields = [
            "id", "product", "product_name", "product_slug", "name", "rating", "text", "bought", "status", "reply",
            "created",
        ]  # fmt: skip
        # слова и оценку покупателя менять нельзя — только показать, скрыть или ответить
        read_only_fields = ["product", "name", "rating", "text", "bought", "created"]


class ManageReviewViewSet(
    mixins.ListModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    """Кабинет: отзывы о товарах продавца. ?status=pending|approved|rejected; PATCH {status, reply}."""

    serializer_class = ManageReviewSerializer
    permission_classes = [IsWarehouseStaff]
    pagination_class = ReviewPagination
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def _own(self):
        reviews = ProductReview.objects.select_related("product")
        seller = get_active_seller(self.request.user)
        return reviews.filter(product__seller=seller) if seller else reviews  # без профиля продавца — только админ

    def get_queryset(self):
        wanted = self.request.query_params.get("status")
        return self._own().filter(status=wanted) if self.action == "list" and wanted else self._own()

    def get_object(self):
        # IsWarehouseStaff.has_object_permission не знает отзывов: чужие отсекает queryset
        return get_object_or_404(self.get_queryset(), pk=self.kwargs["pk"])

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        counts = dict(self._own().order_by().values("status").annotate(n=Count("id")).values_list("status", "n"))
        response.data["counts"] = {code: counts.get(code, 0) for code, _label in ProductReview.STATUSES}
        return response
