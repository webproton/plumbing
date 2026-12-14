"""Скидки на группы товаров: расчёт, кабинет, синхронизация прайса, сайт."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from rest_framework.test import APIClient

from app.apps.imports import services
from app.apps.imports.models import ImportSource
from app.apps.products import promo
from app.apps.products.models import CategoryDiscount
from app.apps.products.tasks import refresh_promos_task
from app.apps.products.tests.factories import CategoryFactory, ProductVariantFactory
from app.apps.warehouse.tests.factories import SellerFactory

pytestmark = pytest.mark.django_db


def test_fields_for_math():
    f = promo.fields_for(Decimal("18403"), None, 5)
    assert (f["price"], f["original_price"], f["discount"]) == (Decimal("17483"), Decimal("18403"), 5)
    assert (f["promo_percent"], f["promo_base_price"]) == (5, Decimal("18403"))
    # своя скидка поставщика больше — оставляем её
    own = promo.fields_for(Decimal("900"), Decimal("1000"), 5)
    assert (own["price"], own["discount"], own["promo_percent"]) == (Decimal("900"), 10, 0)
    # своя меньше — покупатель видит ровно −5 % от зачёркнутой
    small = promo.fields_for(Decimal("980"), Decimal("1000"), 5)
    assert (small["price"], small["original_price"], small["discount"]) == (Decimal("950"), Decimal("1000"), 5)


@pytest.fixture
def tree():
    root = CategoryFactory(name="Котли", slug="kotly-opalennia")
    gas = CategoryFactory(name="Газові", slug="kotly-gazovi", parent=root)
    el = CategoryFactory(name="Електричні", slug="kotly-elektrychni", parent=root)
    return root, gas, el


def client_for(seller):
    client = APIClient()
    client.force_authenticate(seller.user)
    return client


def test_cabinet_sets_discounts_inherit_override_and_remove(tree, django_capture_on_commit_callbacks):
    root, gas, el = tree
    seller = SellerFactory()
    v_gas = ProductVariantFactory(product__seller=seller, product__category=gas, price=Decimal("1000"))
    v_el = ProductVariantFactory(product__seller=seller, product__category=el, price=Decimal("2000"))
    alien = ProductVariantFactory(product__seller=SellerFactory(), product__category=gas, price=Decimal("1000"))
    client, url = client_for(seller), reverse("products:manage-discounts")

    body = {"discounts": [{"category": root.pk, "percent": 5}, {"category": el.pk, "percent": 0}]}
    with django_capture_on_commit_callbacks(execute=True):
        resp = client.put(url, body, format="json")
    assert resp.status_code == 200, resp.json()
    counts = {c["id"]: c["count"] for c in resp.json()["categories"]}
    assert counts[root.pk] == 2 and counts[gas.pk] == 1
    for v in (v_gas, v_el, alien):
        v.refresh_from_db()
    assert (v_gas.price, v_gas.original_price, v_gas.discount, v_gas.promo_percent) == (
        Decimal("950.00"),
        Decimal("1000.00"),
        5,
        5,
    )
    assert (v_el.price, v_el.discount) == (Decimal("2000.00"), 0)  # 0 % у подкатегории — без скидки
    assert alien.price == Decimal("1000.00")  # чужие товары не трогаем

    # на сайте: полоса и пометки
    promos = APIClient().get(reverse("products:promos")).json()
    assert promos == [{"slug": "kotly-opalennia", "name": "Котли", "percent": 5, "until": None}]

    # сняли скидку — цена вернулась как была
    with django_capture_on_commit_callbacks(execute=True):
        client.put(url, {"discounts": []}, format="json")
    v_gas.refresh_from_db()
    assert (v_gas.price, v_gas.original_price, v_gas.discount, v_gas.promo_percent) == (
        Decimal("1000.00"),
        None,
        0,
        0,
    )


def test_expired_discount_is_removed_by_schedule(tree):
    root, gas, _el = tree
    seller = SellerFactory()
    v = ProductVariantFactory(product__seller=seller, product__category=gas, price=Decimal("1000"))
    row = CategoryDiscount.objects.create(seller=seller, category=root, percent=10, until=promo.today())
    refresh_promos_task(seller.pk)
    v.refresh_from_db()
    assert v.price == Decimal("900.00")
    CategoryDiscount.objects.filter(pk=row.pk).update(until=promo.today() - timedelta(days=1))
    refresh_promos_task()  # по расписанию — все продавцы
    v.refresh_from_db()
    assert (v.price, v.promo_percent) == (Decimal("1000.00"), 0)


def test_seller_edits_base_price_promo_stays_on_top(tree):
    root, gas, _el = tree
    seller = SellerFactory()
    v = ProductVariantFactory(product__seller=seller, product__category=gas, price=Decimal("1000"))
    CategoryDiscount.objects.create(seller=seller, category=root, percent=5)
    refresh_promos_task(seller.pk)
    url = reverse("products:manage-variant-detail", args=[v.pk])
    client = client_for(seller)
    data = client.get(reverse("products:manage-product-detail", args=[v.product_id])).json()["variants"][0]
    assert (Decimal(data["base_price"]), data["promo_percent"]) == (Decimal("1000"), 5)

    resp = client.patch(url, {"price": "2000"}, format="json")
    assert resp.status_code == 200, resp.json()
    v.refresh_from_db()
    assert (v.price, v.original_price, v.promo_base_price) == (Decimal("1900.00"), Decimal("2000.00"), Decimal("2000"))


def test_feed_sync_keeps_promo_on_new_price(tree):
    seller = SellerFactory()
    root, gas, _el = tree
    v = ProductVariantFactory(product__seller=seller, product__category=gas, code="K-1", price=Decimal("1"))
    CategoryDiscount.objects.create(seller=seller, category=root, percent=5)
    feed = (
        b'<yml_catalog><shop><currencies><currency id="UAH"/></currencies><categories><category id="1">K</category>'
        b'</categories><offers><offer id="A" available="true"><name>Kotel</name><price>2000</price>'
        b"<currencyId>UAH</currencyId><categoryId>1</categoryId><vendorCode>K-1</vendorCode></offer></offers>"
        b"</shop></yml_catalog>"
    )
    source = ImportSource(seller=seller, name="Фід", kind="feed")
    source.file.save("feed.yml", SimpleUploadedFile("feed.yml", feed), save=False)
    source.save()
    services.sync_source(source)
    v.refresh_from_db()
    assert (v.price, v.original_price, v.promo_base_price) == (Decimal("1900.00"), Decimal("2000.00"), Decimal("2000"))
    # повторная синхронизация с той же ценой ничего не меняет
    run = services.sync_source(source)
    assert run.stats["price_changed"] == 0
