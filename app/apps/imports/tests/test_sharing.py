"""Выгрузка текущего прайса источника и «Поделиться прайсом с другим магазином» по точному коду."""

import io
from decimal import Decimal

import pytest
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.urls import reverse
from openpyxl import load_workbook
from rest_framework.test import APIClient

from app.apps.imports import sharing
from app.apps.imports.models import ImportSource, SupplierItem
from app.apps.warehouse.tests.factories import SellerFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def clean_cache():
    cache.clear()


@pytest.fixture
def source(seller):
    src = ImportSource.objects.create(
        seller=seller,
        name="Sanwell",
        url="https://example.com/feed.xml",
        auth_type=ImportSource.AUTH_BEARER,
        auth_login="manager@example.com",
        options={"items_path": "offers"},
        field_map={"sku": "code"},
        partner_discount_percent=Decimal("17.5"),
        currency_rates={"USD": 41.5},
        sync_interval_minutes=60,
    )
    src.secret = "very-secret-token"
    src.save()
    SupplierItem.objects.create(
        source=src,
        external_id="1",
        sku="TBW-KT",
        name="Кран",
        brand="Koer",
        price=Decimal("1250.0000"),
        cost=Decimal("900"),
        currency="UAH",
        quantity=Decimal("3"),
        available=True,
        photos=["https://example.com/1.jpg"],
    )
    return src


def test_export_has_all_items(client, source):
    resp = client.get(reverse("imports:source-export", args=[source.pk]))
    assert resp.status_code == 200
    assert "attachment" in resp["Content-Disposition"] and ".xlsx" in resp["Content-Disposition"]
    sheet = load_workbook(io.BytesIO(resp.content)).active
    rows = list(sheet.values)
    assert rows[0][0] == "Код" and rows[1][0] == "TBW-KT"
    assert rows[1][2] == "Кран" and rows[1][5] == 900 and rows[1][7] == 1250
    assert rows[1][13] == "https://example.com/1.jpg" and rows[1][-1] == "1"


def test_original_file(client, source):
    assert client.get(reverse("imports:source-original", args=[source.pk])).status_code == 404
    source.file.save("price.csv", ContentFile(b"code;name\n1;A\n"))
    resp = client.get(reverse("imports:source-original", args=[source.pk]))
    assert resp.status_code == 200 and b"".join(resp.streaming_content) == b"code;name\n1;A\n"


def test_share_code_is_stable(client, seller):
    first = client.get(reverse("imports:source-share-code")).json()["code"]
    assert len(first) == 9 and first[4] == "-"
    assert client.get(reverse("imports:source-share-code")).json()["code"] == first
    seller.refresh_from_db()
    assert seller.share_code == first


def _other_client(seller):
    c = APIClient()
    c.force_authenticate(seller.user)
    return c


def test_share_price_gives_items_and_file(client, source):
    other = SellerFactory()
    code = other.ensure_share_code()
    resp = client.post(
        reverse("imports:source-share", args=[source.pk]), {"code": code.lower().replace("-", " ")}, format="json"
    )
    assert resp.status_code == 201, resp.content
    assert resp.json()["items"] == 1 and resp.json()["with_cost"] is False
    copy = ImportSource.objects.get(seller=other)
    # прайс, а не настройки отправителя: файл Excel, без ссылки, пароля, токена, логина, скидки
    assert copy.kind == "feed" and copy.format == "xlsx" and copy.file and copy.url == ""
    assert copy.secret == "" and copy.auth_login == "" and copy.auth_type == "none"
    assert copy.partner_discount_percent == 0 and copy.sync_interval_minutes == 0
    assert copy.currency_rates == {"USD": 41.5}
    assert source.seller.shop_name in copy.name
    item = copy.items.get()
    assert (item.sku, item.name, item.price, item.quantity) == ("TBW-KT", "Кран", Decimal("1250"), Decimal("3"))
    assert item.photos == ["https://example.com/1.jpg"] and item.status == "new" and item.variant is None
    assert item.cost is None  # закупку без галочки не передаём
    with copy.file.open("rb") as f:
        header = next(load_workbook(io.BytesIO(f.read())).active.values)
    assert "Закупка" not in header and "РРЦ" in header
    # получатель видит копию у себя, отправитель — нет
    other_client = _other_client(other)
    assert other_client.get(reverse("imports:source-detail", args=[copy.pk])).status_code == 200
    assert client.get(reverse("imports:source-detail", args=[copy.pk])).status_code == 404


def test_share_price_with_cost(client, source):
    other = SellerFactory()
    resp = client.post(
        reverse("imports:source-share", args=[source.pk]),
        {"code": other.ensure_share_code(), "with_cost": "1"},
        format="json",
    )
    assert resp.status_code == 201
    assert ImportSource.objects.get(seller=other).items.get().cost == Decimal("900")


def test_shared_file_resyncs_same_items(client, source):
    """Получатель нажал «Синхронізувати» — файл читается, те же позиции, без дублей."""
    from app.apps.imports import services

    other = SellerFactory()
    client.post(
        reverse("imports:source-share", args=[source.pk]),
        {"code": other.ensure_share_code(), "with_cost": "1"},
        format="json",
    )
    copy = ImportSource.objects.get(seller=other)
    run = services.sync_source(copy)
    assert run.status != "failed", run.error
    item = copy.items.get()  # те же позиции, без дублей
    assert (item.external_id, item.sku, item.price, item.cost) == ("1", "TBW-KT", Decimal("1250"), Decimal("900"))
    assert item.photos == ["https://example.com/1.jpg"]


def test_share_needs_exact_code(client, source, seller):
    url = reverse("imports:source-share", args=[source.pk])
    other = SellerFactory()
    other.ensure_share_code()
    for code in ["", other.shop_name, other.share_code[:4], "ZZZZ-ZZZZ"]:
        resp = client.post(url, {"code": code}, format="json")
        assert resp.status_code == 400 and "code" in resp.json()
    assert client.post(url, {"code": seller.ensure_share_code()}, format="json").status_code == 400  # свой код
    assert not ImportSource.objects.filter(seller=other).exists()


def test_share_attempts_limited(client, source):
    url = reverse("imports:source-share", args=[source.pk])
    for _n in range(sharing.SHARE_ATTEMPTS):
        client.post(url, {"code": "ZZZZ-ZZZZ"}, format="json")
    other = SellerFactory()
    resp = client.post(url, {"code": other.ensure_share_code()}, format="json")
    assert resp.status_code == 400 and not ImportSource.objects.filter(seller=other).exists()


def test_share_foreign_source_forbidden(source):
    stranger = SellerFactory()
    c = APIClient()
    c.force_authenticate(stranger.user)
    assert (
        c.post(reverse("imports:source-share", args=[source.pk]), {"code": "ABCD-EFGH"}, format="json").status_code
        == 404
    )
    assert c.get(reverse("imports:source-export", args=[source.pk])).status_code == 404


def test_normalize_code():
    assert sharing.normalize_code(" k7m2 - qx9p ") == "K7M2-QX9P"
    assert sharing.normalize_code("K7M2") == ""
