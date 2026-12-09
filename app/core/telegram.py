"""Отправка сообщений менеджерам в Telegram."""

import html
import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

TIMEOUT = 5  # сек.; без таймаута зависший api.telegram.org блокировал воркер gunicorn


def esc(value) -> str:
    """Экранирует пользовательские данные для parse_mode=HTML."""
    return html.escape(str(value)) if value not in (None, "") else "—"


def manager_chat_ids() -> list:
    """Кому писать о заказах и заявках: всем из MANAGERS (решение владельца 09.12.2026 — каждый видит всё)."""
    return list(dict.fromkeys(settings.TELEGRAM_MANAGERS))


def send_to_managers(text) -> bool:
    """→ True, если дошло хотя бы одному."""
    return sum(send_message(chat_id, text) for chat_id in manager_chat_ids()) > 0


def send_message(chat_id, text) -> bool:
    token = settings.TELEGRAM_BOT_TOKEN
    if not token or not chat_id:
        logger.warning("Telegram не настроен (TOKEN_BOT / MANAGERS), сообщение не отправлено")
        return False
    try:
        resp = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            data={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
            timeout=TIMEOUT,
        )
    except requests.RequestException as exc:
        logger.error("Telegram недоступен: %s", exc)
        return False
    if not resp.ok:
        logger.error("Telegram вернул %s: %s", resp.status_code, resp.text[:200])
    return resp.ok
