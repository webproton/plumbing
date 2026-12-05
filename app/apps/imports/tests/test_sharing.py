"""Выгрузка текущего прайса источника и «Поделиться с другим магазином» по точному коду."""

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
    assert rows[1][-1] == "https://example.com/1.jpg"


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


def test_share_copies_without_secrets(client, source):
    other = SellerFactory()
    code = other.ensure_share_code()
    resp = client.post(
        reverse("imports:source-share", args=[source.pk]), {"code": code.lower().replace("-", " ")}, format="json"
    )
    assert resp.status_code == 201, resp.content
    assert resp.json()["needs_secret"] is True
    copy = ImportSource.objects.get(seller=other)
    assert copy.url == source.url and copy.options == source.options and copy.field_map == source.field_map
    assert copy.secret == "" and copy.auth_login == ""  # пароль, токен и логин не передаются
    assert copy.partner_discount_percent == 0 and copy.currency_rates == {}  # условия отправителя — тоже
    assert copy.sync_interval_minutes == 0 and copy.items.count() == 0
    assert source.seller.shop_name in copy.name
    # получатель видит копию у себя, отправитель — нет
    other_client = APIClient()
    other_client.force_authenticate(other.user)
    assert other_client.get(reverse("imports:source-detail", args=[copy.pk])).status_code == 200
    assert client.get(reverse("imports:source-detail", args=[copy.pk])).status_code == 404


def test_share_copies_uploaded_file(client, source):
    source.file.save("price.csv", ContentFile(b"code;name\n1;A\n"))
    other = SellerFactory()
    client.post(reverse("imports:source-share", args=[source.pk]), {"code": other.ensure_share_code()}, format="json")
    copy = ImportSource.objects.get(seller=other)
    assert copy.file and copy.file.name != source.file.name
    with copy.file.open("rb") as f:
        assert f.read() == b"code;name\n1;A\n"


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
