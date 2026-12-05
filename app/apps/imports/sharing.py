"""
Источник товаров: выгрузить текущий прайс и поделиться источником с другим магазином.

Выгрузка — Excel со всеми позициями, как они лежат после последней синхронизации (название, код, цены, остаток…).
Поделиться — только по точному коду магазина (Seller.share_code): списка и поиска магазинов нет.
Копия получает ссылку, файл, формат, сопоставление колонок и настройки обхода, но НЕ пароль/токен/логин,
НЕ скидку партнёра и курсы (это условия отправителя) — получатель вписывает свои.
"""

import io
import re
from datetime import date

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils.translation import gettext as _
from openpyxl import Workbook

from app.apps.sellers.models import Seller

from .models import ImportSource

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
]
# секрет и логин не копируем; для «ключа в заголовке / параметре» логин — это имя заголовка, его можно
LOGIN_IS_NAME = {ImportSource.AUTH_HEADER, ImportSource.AUTH_QUERY}
SHARE_ATTEMPTS = 10  # неверных кодов в час на пользователя — подбирать код бессмысленно


def safe_filename(name: str) -> str:
    return re.sub(r"[^\w.-]+", "-", name, flags=re.ASCII).strip("-")[:60] or "source"


def export_items(source: ImportSource) -> bytes:
    """Все позиции источника → Excel (write-only: десятки тысяч строк без лишней памяти)."""
    wb = Workbook(write_only=True)
    ws = wb.create_sheet(_("Прайс")[:31])
    ws.append([title for _key, title in COLUMNS])
    for item in source.items.order_by("name").iterator(chunk_size=2000):
        row = []
        for key, _title in COLUMNS:
            value = getattr(item, key)
            if key == "photos":
                value = "\n".join(str(p) for p in (value or []))
            elif key == "available":
                value = "" if value is None else ("так" if value else "ні")
            elif key == "cost_currency":
                value = value or (item.currency if item.cost is not None else "")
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


def share_source(source: ImportSource, recipient: Seller) -> ImportSource:
    """Копия источника у другого магазина — без секретов, своих условий и привязок к складу отправителя."""
    copy = ImportSource(
        seller=recipient,
        name=f"{source.name} ({_('от')} {source.seller.shop_name})"[:150],
        kind=source.kind,
        url=source.url,
        format=source.format,
        auth_type=source.auth_type,
        auth_login=source.auth_login if source.auth_type in LOGIN_IS_NAME else "",
        adapter=source.adapter,
        field_map=source.field_map,
        options=source.options,
        currency=source.currency,
        price_mode=source.price_mode,
        markup_percent=source.markup_percent,
        price_rounding=source.price_rounding,
        is_active=True,
        sync_interval_minutes=0,  # пока получатель не проверит — только вручную
    )
    if source.file:
        with source.file.open("rb") as f:
            copy.file.save(source.file.name.rsplit("/", 1)[-1], ContentFile(f.read()), save=False)
    copy.save()
    return copy
