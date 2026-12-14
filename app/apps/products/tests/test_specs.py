"""Характеристики текстом в кабинете: разбор таблицы с сайта и «Назва: значення»; «под заказ» без прайса."""

from decimal import Decimal

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from app.apps.imports.models import ImportSource, SupplierItem
from app.apps.products.specs import parse_specs, specs_text
from app.apps.products.tests.factories import ProductVariantFactory
from app.apps.warehouse.tests.factories import SellerFactory

# так владелец вставил характеристики котла KOER с сайта (14.12.2026): группы без отступа, пары — с отступом
COPIED = """Характеристики
Загальні

    Торгова марка
    KOER

    Тип виробу
    Котли газові

Технічні характеристики

    Тиск газу, мбар
    13

    Продуктивність ГВП ΔT=25 ℃/40 ℃, л/хв
    12,6 / 10,5

Розміри

    Розміри виробу (ВхШхГ)
    690х415х241

Додаткові

    Додаткові характеристики
    Газова автоматика "SIT" Італія. Насос GRUNDFOS
"""


def test_copied_table_with_groups():
    assert parse_specs(COPIED) == {
        "Торгова марка": "KOER",
        "Тип виробу": "Котли газові",
        "Тиск газу, мбар": "13",
        "Продуктивність ГВП ΔT=25 ℃/40 ℃, л/хв": "12,6 / 10,5",
        "Розміри виробу (ВхШхГ)": "690х415х241",
        "Додаткові характеристики": 'Газова автоматика "SIT" Італія. Насос GRUNDFOS',
    }


def test_colon_and_tab_lines():
    text = "Потужність: 24 кВт\r\nКолір\tБілий\n- Вага: 25,4 кг\n\nГабарити: 690х415х241"
    assert parse_specs(text) == {
        "Потужність": "24 кВт",
        "Колір": "Білий",
        "Вага": "25,4 кг",
        "Габарити": "690х415х241",
    }


def test_round_trip_and_empty():
    assert parse_specs("") == {} and parse_specs("   \n\n") == {}
    specs = {"Потужність": "24 кВт", "Колір": "Білий"}
    assert parse_specs(specs_text(specs)) == specs


@pytest.mark.django_db
def test_seller_sets_specs_and_on_order():
    seller = SellerFactory()
    client = APIClient()
    client.force_authenticate(seller.user)
    variant = ProductVariantFactory(product__seller=seller)
    url = reverse("products:manage-variant-detail", args=[variant.pk])

    resp = client.patch(url, {"specs": COPIED, "on_order": True, "on_order_days": 5}, format="json")
    assert resp.status_code == 200, resp.json()
    variant.refresh_from_db()
    assert variant.attributes["Тип виробу"] == "Котли газові"
    assert (variant.supplier_qty, variant.supplier_days) == (Decimal("999"), 5)
    assert resp.json()["specs_text"].startswith("Торгова марка: KOER\n")

    client.patch(url, {"on_order": False}, format="json")
    variant.refresh_from_db()
    assert (variant.supplier_qty, variant.supplier_days) == (None, None)


@pytest.mark.django_db
def test_on_order_from_feed_is_not_overwritten():
    seller = SellerFactory()
    client = APIClient()
    client.force_authenticate(seller.user)
    variant = ProductVariantFactory(product__seller=seller, supplier_qty=Decimal("4"), supplier_days=2)
    source = ImportSource.objects.create(seller=seller, name="Прайс")
    SupplierItem.objects.create(source=source, external_id="1", variant=variant, status=SupplierItem.LINKED)
    url = reverse("products:manage-variant-detail", args=[variant.pk])

    resp = client.patch(url, {"on_order": False}, format="json")
    assert resp.status_code == 200 and resp.json()["from_feed"] is True
    variant.refresh_from_db()
    assert (variant.supplier_qty, variant.supplier_days) == (Decimal("4"), 2)


@pytest.mark.django_db
def test_seller_sets_stock_qty_through_warehouse_journal():
    from app.apps.warehouse.models import StockMovement, Warehouse

    seller = SellerFactory()
    client = APIClient()
    client.force_authenticate(seller.user)
    variant = ProductVariantFactory(product__seller=seller)
    url = reverse("products:manage-variant-detail", args=[variant.pk])

    resp = client.patch(url, {"stock_qty": "10"}, format="json")
    assert resp.status_code == 200, resp.json()
    assert Decimal(resp.json()["available_stock"]) == 10
    warehouse = Warehouse.objects.get(seller=seller)
    assert warehouse.is_default
    assert StockMovement.objects.filter(variant=variant, movement_type=StockMovement.ADJUSTMENT).count() == 1

    resp = client.patch(url, {"stock_qty": "3"}, format="json")
    variant.refresh_from_db()
    assert variant.stock == 3
    assert StockMovement.objects.filter(variant=variant, movement_type=StockMovement.ADJUSTMENT_OUT).count() == 1

    assert client.patch(url, {"stock_qty": "-1"}, format="json").status_code == 400
