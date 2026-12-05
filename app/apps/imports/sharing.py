"""
Источник товаров: выгрузить текущий прайс и поделиться этим прайсом с другим магазином.

Выгрузка — Excel со всеми позициями, как они лежат после последней синхронизации (название, код, цены, остаток…).
Поделиться — только по точному коду магазина (Seller.share_code): списка и поиска магазинов нет.
Получатель видит у себя новый источник «Прайс … від магазину …»: тот же Excel-файл и все позиции сразу
(фото, описание, характеристики), без синхронизации. Настройки источника отправителя (ссылка, пароль, токен,
скидка партнёра) не передаются вовсе; закупочные цены — только если отправитель отметил галочку.
"""

import io
import re
from datetime import date

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils.translation import gettext as _
from openpyxl import Workbook

from app.apps.sellers.models import Seller

from .models import ImportSource, SupplierItem

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
COLUMNS = [
    ("sku", "Код"),
    ("barcode", "Штрихкод"),
    ("name", "Назва"),
    ("brand", "Бренд"),
    ("category_name", "Категорія"),
    ("cost", "Закупка"),
    ("cost_currency", "Валюта закупки"),
    ("price", "РРЦ"),
    ("old_price", "Стара ціна"),
    ("currency", "Валюта"),
    ("quantity", "Залишок"),
    ("available", "Є у постачальника"),
    ("url", "Посилання"),
    ("photos", "Фото"),
    ("description", "Опис"),
    ("external_id", "ID постачальника"),
]
COST_KEYS = {"cost", "cost_currency"}
SHARE_ATTEMPTS = 10  # неверных кодов в час на пользователя — подбирать код бессмысленно


def safe_filename(name: str) -> str:
    return re.sub(r"[^\w.-]+", "-", name, flags=re.ASCII).strip("-")[:60] or "source"


def _columns(with_cost: bool) -> list[tuple[str, str]]:
    return [(key, title) for key, title in COLUMNS if with_cost or key not in COST_KEYS]


def export_items(source: ImportSource, with_cost: bool = True) -> bytes:
    """Все позиции источника → Excel (write-only: десятки тысяч строк без лишней памяти)."""
    columns = _columns(with_cost)
    wb = Workbook(write_only=True)
    ws = wb.create_sheet(_("Прайс")[:31])
    ws.append([title for _key, title in columns])
    for item in source.items.order_by("name").iterator(chunk_size=2000):
        row = []
        for key, _title in columns:
            value = getattr(item, key)
            if key == "photos":
                value = "\n".join(str(p) for p in (value or []))
            elif key == "available":
                value = "" if value is None else ("так" if value else "ні")
            elif key == "cost_currency":
                value = value or (item.currency if item.cost is not None else "")
            elif key == "description":
                value = (value or "")[:32000]  # предел ячейки Excel
            elif value is not None and hasattr(value, "normalize"):
                value = float(value)
            row.append("" if value is None else value)
        ws.append(row)
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def export_filename(source: ImportSource) -> str:
    return f"{safe_filename(source.name)}-{date.today():%Y%m%d}.xlsx"


def normalize_code(raw: str) -> str:
    """«k7m2qx9p», «K7M2 - QX9P» → «K7M2-QX9P»."""
    code = re.sub(r"[^0-9A-Za-z]", "", raw or "").upper()
    return f"{code[:4]}-{code[4:]}" if len(code) == 8 else ""


class ShareError(Exception):
    pass


def find_recipient(user, sender: Seller, raw_code: str) -> Seller:
    key = f"imports:share-attempts:{user.pk}"
    if cache.get(key, 0) >= SHARE_ATTEMPTS:
        raise ShareError(_("Слишком много попыток. Попробуйте через час"))
    code = normalize_code(raw_code)
    recipient = Seller.objects.filter(share_code=code, is_approved=True).first() if code else None
    if recipient is None or not recipient.is_active:
        cache.set(key, cache.get(key, 0) + 1, 3600)
        raise ShareError(_("Магазин с таким кодом не найден. Код состоит из 8 знаков, например K7M2-QX9P"))
    if recipient.pk == sender.pk:
        raise ShareError(_("Это код вашего же магазина"))
    return recipient


SHARED_FIELDS = [
    "external_id",
    "sku",
    "barcode",
    "name",
    "brand",
    "category_name",
    "description",
    "url",
    "price",
    "old_price",
    "currency",
    "quantity",
    "available",
    "photos",
    "params",
    "data_hash",
    "missing",
]


def share_price(source: ImportSource, recipient: Seller, with_cost: bool = False) -> tuple[ImportSource, int]:
    """Прайс источника → новый источник у другого магазина: Excel-файл и все позиции сразу."""
    shop = source.seller.shop_name
    copy = ImportSource(
        seller=recipient,
        name=f"{source.name} ({_('от')} {shop})"[:150],
        kind=ImportSource.KIND_FEED,
        format="xlsx",
        # колонки файла названы нами — сопоставление точное, повторная синхронизация из файла сработает
        field_map={key: title for key, title in _columns(with_cost)},
        currency=source.currency,
        currency_rates=source.currency_rates,  # курс нужен, чтобы цены в $ и € пересчитались так же
        last_status="ok",
        last_sync_at=source.last_sync_at,
    )
    copy.file.save(export_filename(source), ContentFile(export_items(source, with_cost)), save=False)
    copy.save()
    batch = []
    for item in source.items.iterator(chunk_size=2000):
        new = SupplierItem(source=copy, **{f: getattr(item, f) for f in SHARED_FIELDS})
        if with_cost:
            new.cost, new.cost_currency = item.cost, item.cost_currency
        batch.append(new)
        if len(batch) >= 2000:
            SupplierItem.objects.bulk_create(batch)
            batch = []
    SupplierItem.objects.bulk_create(batch)
    return copy, copy.items.count()
