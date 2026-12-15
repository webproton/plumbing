"""Фото поставщиков: уменьшаем перед сохранением и бережём диск сервера."""

import random
from io import BytesIO, StringIO
from types import SimpleNamespace

import pytest
from django.core.management import call_command
from PIL import Image

from app.apps.imports import photos
from app.apps.imports.models import ImportSource, SupplierItem
from app.apps.products.tests.factories import ProductVariantFactory
from app.apps.warehouse.tests.factories import SellerFactory

pytestmark = pytest.mark.django_db


def _png(width, height) -> bytes:
    out = BytesIO()
    Image.new("RGBA", (width, height), (200, 30, 30, 128)).save(out, "PNG")
    return out.getvalue()


def test_photos_are_shrunk_to_jpeg_and_capped(monkeypatch):
    big = _png(3200, 2000)
    monkeypatch.setattr(photos, "fetch", lambda url, **kw: SimpleNamespace(content=big))
    variant = ProductVariantFactory()
    saved = photos.download_product_photos(variant.pk, [f"https://cdn.example.com/{i}.png" for i in range(10)])
    assert saved == photos.MAX_PHOTOS == 6
    product = variant.product
    product.refresh_from_db()
    with Image.open(product.photo.path) as img:
        assert img.format == "JPEG" and max(img.size) == 1600
    assert product.photo.size < len(big)


def test_no_download_when_disk_is_almost_full(monkeypatch):
    monkeypatch.setattr(photos, "fetch", lambda url, **kw: SimpleNamespace(content=_png(100, 100)))
    monkeypatch.setattr(photos, "disk_full", lambda: True)
    variant = ProductVariantFactory()
    assert photos.download_product_photos(variant.pk, ["https://cdn.example.com/1.png"]) == 0
    variant.product.refresh_from_db()
    assert not variant.product.photo


def _pattern(seed: int, size=(400, 300)) -> bytes:
    """Картинка из крупных клеток: у разных seed — разные, у одного — одинаковые и после уменьшения."""
    rnd = random.Random(seed)
    small = Image.new("RGB", (16, 12))
    small.putdata([(rnd.randrange(256),) * 3 for _ in range(16 * 12)])
    out = BytesIO()
    small.resize(size, Image.Resampling.NEAREST).save(out, "PNG")
    return out.getvalue()


def _supplier(monkeypatch, pictures: dict[str, bytes]) -> list[str]:
    """Сервер поставщика с такими фото; возвращает список, куда пишутся запросы."""
    asked = []

    def fetch(url, **kw):
        asked.append(url)
        if url not in pictures:
            raise photos.FetchError("404")
        return SimpleNamespace(content=pictures[url])

    monkeypatch.setattr(photos, "fetch", fetch)
    return asked


def test_top_up_adds_only_missing_and_different_photos(monkeypatch):
    pictures = {"https://s/1": _pattern(1), "https://s/2": _pattern(2), "https://s/2b": _pattern(2, (800, 600))}
    asked = _supplier(monkeypatch, {**pictures, "https://s/3": _pattern(3)})
    variant = ProductVariantFactory()
    photos.download_product_photos(variant.pk, ["https://s/1"])
    product = variant.product
    product.refresh_from_db()
    main = product.photo.name
    asked.clear()

    urls = ["https://s/1", "https://s/2", "https://s/2b", "https://s/404", "https://s/3"]
    assert photos.top_up_product_photos(product, urls, variant) == 2  # 2b — то же фото крупнее, 404 — пропущено
    assert "https://s/1" not in asked  # главное второй раз не качаем
    product.refresh_from_db()
    assert product.photo.name == main and product.photos.count() == 2
    assert photos.top_up_product_photos(product, urls, variant) == 0  # повторный запуск ничего не дублирует
    assert product.photos.count() == 2


def test_top_up_command_takes_products_with_fewer_photos_than_supplier(monkeypatch):
    asked = _supplier(monkeypatch, {f"https://s/{i}": _pattern(i) for i in range(1, 12)})
    source = ImportSource.objects.create(name="s", seller=SellerFactory())
    one, full, empty = ProductVariantFactory(), ProductVariantFactory(), ProductVariantFactory()
    for number, (variant, urls) in enumerate(
        [(one, [f"https://s/{i}" for i in range(1, 11)]), (full, ["https://s/1"]), (empty, ["https://s/11"])]
    ):
        SupplierItem.objects.create(source=source, external_id=str(number), variant=variant, photos=urls)
    photos.download_product_photos(one.pk, ["https://s/1"])
    photos.download_product_photos(full.pk, ["https://s/1"])
    asked.clear()

    call_command("top_up_photos", pause=0, stdout=StringIO())
    for variant in (one, full, empty):
        variant.product.refresh_from_db()
    assert one.product.photos.count() == photos.MAX_PHOTOS - 1
    assert full.product.photos.count() == 0
    assert empty.product.photo and empty.product.photos.count() == 0  # фото не было вовсе — стало главным
    assert "https://s/1" not in asked
