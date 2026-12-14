"""«Всі товари в наявності» (настройки сайта): нет «Немає в наявності», заказать можно всё — без остатка уходит под заказ."""

from decimal import Decimal

import pytest
from rest_framework.exceptions import ValidationError

from app.apps.callback.models import SiteSettings
from app.apps.orders import services
from app.apps.orders.tests.test_order_flow import _cart, _variant
from app.apps.products.serializers import ProductVariantSerializer
from app.apps.warehouse.stock import InsufficientStockError

pytestmark = pytest.mark.django_db


def _switch(on):
    s = SiteSettings.current()
    s.phone = s.phone or "+380000000000"
    s.always_in_stock = on
    s.save()


def test_off_keeps_out_of_stock_and_blocks_order():
    variant = _variant(stock_qty=0)
    assert ProductVariantSerializer(variant).data["in_stock"] is False
    with pytest.raises((ValidationError, InsufficientStockError)):
        services.create_order_from_cart(_cart(items=[(variant, 2)]), customer_name="Тест", phone_number="0501234567")


def test_on_shows_in_stock_and_orders_without_stock():
    _switch(True)
    empty, stocked = _variant(stock_qty=0), _variant(stock_qty=5)
    data = ProductVariantSerializer(empty).data
    assert data["in_stock"] is True and Decimal(data["orderable_qty"]) >= 999

    order = services.create_order_from_cart(
        _cart(items=[(empty, 2), (stocked, 3)]), customer_name="Тест", phone_number="0501234567"
    )
    lines = {i.variant_id: i for i in order.items.all()}
    assert lines[empty.pk].on_order is True  # своего нет — под заказ, склад не трогаем
    assert lines[stocked.pk].on_order is False  # своё есть — резервируем как раньше
    stocked.refresh_from_db()
    assert stocked.reserved == 3

    _switch(False)  # выключили — снова честный остаток
    empty.refresh_from_db()
    assert ProductVariantSerializer(empty).data["in_stock"] is False
