from django.urls import include, path
from rest_framework.routers import DefaultRouter

from app.apps.products.manage import (
    ManageBrandsView,
    ManageCategoryViewSet,
    ManageProductViewSet,
    ManageVariantViewSet,
)
from app.apps.products.promo_views import ManageDiscountsView, PromosView
from app.apps.products.reviews import ManageReviewViewSet, ProductReviewsView
from app.apps.products.views import CategoryList, NewProducts, PopularView, ProductListView, WishlistViewSet

app_name = "products"

router = DefaultRouter()
router.register(r"products", ProductListView, basename="product")

router.register(r"category", CategoryList, basename="category")


router.register(r"new_products", NewProducts, basename="new-products")

router.register(r"wishlist", WishlistViewSet, basename="wishlist")

# редактор товаров кабинета продавца
router.register(r"manage/products", ManageProductViewSet, basename="manage-product")
router.register(r"manage/variants", ManageVariantViewSet, basename="manage-variant")
router.register(r"manage/categories", ManageCategoryViewSet, basename="manage-category")
router.register(r"manage/brands", ManageBrandsView, basename="manage-brand")
router.register(r"manage/reviews", ManageReviewViewSet, basename="manage-review")


urlpatterns = [
    path("popular/", PopularView.as_view(), name="popular"),
    path("promos/", PromosView.as_view(), name="promos"),
    path("manage/discounts/", ManageDiscountsView.as_view(), name="manage-discounts"),
    path("products/<slug:slug>/reviews/", ProductReviewsView.as_view(), name="product-reviews"),
    path("", include(router.urls)),
]
