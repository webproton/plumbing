"""Отзывы: видны только после подтверждения, оценка считается по подтверждённым, чужие отзывы не тронуть."""

from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from app.apps.accounts.tests.factories import UserFactory
from app.apps.products.models import ProductReview
from app.apps.products.tests.factories import ProductVariantFactory
from app.apps.warehouse.tests.factories import SellerFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def sent(monkeypatch):
    messages = []
    monkeypatch.setattr("app.core.telegram.manager_chat_ids", lambda: [1])
    monkeypatch.setattr("app.core.telegram.send_to_managers", lambda text: messages.append(text) or True)
    return messages


@pytest.fixture
def seller():
    return SellerFactory()


@pytest.fixture
def product(seller):
    return ProductVariantFactory(product__seller=seller, product__name="Генератор").product


def client_for(user=None):
    client = APIClient()
    if user:
        client.force_authenticate(user)
    return client


def url(product):
    return f"/api/products/{product.slug}/reviews/"


def test_review_waits_for_approval_then_shows_with_rating(product, seller, sent):
    guest = client_for()
    resp = guest.post(url(product), {"name": "Олена", "rating": 4, "text": "Тихий <b>генератор</b>"}, format="json")
    assert resp.status_code == 201 and resp.json() == {"status": "pending"}
    assert "Генератор" in sent[0] and "&lt;b&gt;" in sent[0] and "/seller/reviews" in sent[0]

    page = guest.get(url(product)).json()
    assert page["count"] == 0 and page["rating"] is None
    assert guest.get(f"/api/products/{product.slug}/").json()["reviews_count"] == 0

    cabinet = client_for(seller.user)
    listed = cabinet.get("/api/manage/reviews/?status=pending").json()
    assert listed["counts"] == {"pending": 1, "approved": 0, "rejected": 0}
    pk = listed["results"][0]["id"]
    body = {"status": "approved", "reply": "Дякуємо!", "text": "підмінено", "rating": 5}
    assert cabinet.patch(f"/api/manage/reviews/{pk}/", body, format="json").status_code == 200

    page = guest.get(url(product)).json()
    assert page["count"] == 1 and Decimal(page["rating"]) == 4 and page["stars"]["4"] == 1
    review = page["results"][0]
    # слова и оценку покупателя кабинет не меняет
    assert review["text"] == "Тихий <b>генератор</b>" and review["rating"] == 4 and review["reply"] == "Дякуємо!"
    assert "user" not in review and "status" not in review
    card = guest.get("/api/products/").json()["results"][0]
    assert Decimal(card["rating"]) == 4 and card["reviews_count"] == 1


def test_rating_is_average_and_drops_when_hidden_or_deleted(product):
    a = ProductReview.objects.create(product=product, name="А", rating=5, status="approved")
    ProductReview.objects.create(product=product, name="Б", rating=4, status="approved")
    b = ProductReview.objects.create(product=product, name="В", rating=4, status="approved")
    product.refresh_from_db()
    assert (product.rating, product.reviews_count) == (Decimal("4.33"), 3)
    a.status = "rejected"
    a.save()
    b.delete()
    product.refresh_from_db()
    assert (product.rating, product.reviews_count) == (Decimal("4.00"), 1)
    ProductReview.objects.all().delete()
    product.refresh_from_db()
    assert (product.rating, product.reviews_count) == (None, 0)


@pytest.mark.parametrize("body", [{"name": "", "rating": 5}, {"name": "А", "rating": 6}, {"name": "А", "rating": 0}, {"name": "А"}])
def test_bad_review_is_refused(product, body):
    assert client_for().post(url(product), body, format="json").status_code == 400
    assert not ProductReview.objects.exists()


def test_robot_review_is_silently_dropped(product, sent):
    body = {"name": "Bot", "rating": 5, "text": "spam", "website": "http://spam.example"}
    assert client_for().post(url(product), body, format="json").status_code == 201
    assert not ProductReview.objects.exists() and not sent


def test_other_seller_and_buyers_cannot_moderate(product):
    review = ProductReview.objects.create(product=product, name="А", rating=1)
    path = f"/api/manage/reviews/{review.pk}/"
    assert client_for(SellerFactory().user).patch(path, {"status": "approved"}, format="json").status_code == 404
    assert client_for(UserFactory()).patch(path, {"status": "approved"}, format="json").status_code == 403
    assert client_for().get("/api/manage/reviews/").status_code in (401, 403)
    assert client_for(SellerFactory().user).get("/api/manage/reviews/").json()["count"] == 0


def test_hidden_product_has_no_reviews_page(product):
    product.variants.update(available=False)
    assert client_for().get(url(product)).status_code == 404


def test_flood_is_limited(product):
    codes = [client_for().post(url(product), {"name": "А", "rating": 5}, format="json").status_code for _i in range(12)]
    assert codes[:10] == [201] * 10 and codes[-1] in (403, 429)


def test_buyer_gets_mark(product):
    from app.apps.orders.models import OrderItem
    from app.apps.orders.tests.factories import OrderFactory

    buyer = UserFactory()
    order = OrderFactory(customer=buyer)
    OrderItem.objects.create(
        order=order, product=product, variant=product.variants.first(), name=product.name, unit_price=100, quantity=1
    )
    for user in (buyer, UserFactory()):
        assert client_for(user).post(url(product), {"name": "А", "rating": 5}, format="json").status_code == 201
    assert list(ProductReview.objects.order_by("id").values_list("bought", flat=True)) == [True, False]
