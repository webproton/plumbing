"""Заявка «перезвоните мне»: с расчётом из калькулятора — менеджер видит, что посчитал покупатель."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

pytestmark = pytest.mark.django_db


@pytest.fixture
def sent(monkeypatch):
    messages = []
    monkeypatch.setattr("app.core.telegram.manager_chat_ids", lambda: [1])
    monkeypatch.setattr("app.core.telegram.send_message", lambda chat_id, text: messages.append(text) or True)
    cache.clear()  # ограничение 10 заявок в минуту с адреса
    return messages


def test_comment_goes_to_manager_escaped(sent):
    comment = "Калькулятор: резервне живлення\nСтанція від 700 Вт·год <b>"
    response = APIClient().post("/api/callback/request/", {"phone": "0501234567", "comment": comment}, format="json")
    assert response.status_code == 201
    assert "Станція від 700 Вт·год &lt;b&gt;" in sent[0] and "+380501234567" in sent[0]


def test_every_manager_gets_it(monkeypatch, settings):
    """Заявку видят все из MANAGERS, а не по очереди; дошло хоть одному — успех."""
    settings.TELEGRAM_MANAGERS = ["11", "22", "11"]
    got = []
    monkeypatch.setattr("app.core.telegram.send_message", lambda chat_id, text: got.append(chat_id) or chat_id == "22")
    cache.clear()
    response = APIClient().post("/api/callback/request/", {"phone": "0501234567"}, format="json")
    assert response.status_code == 201 and got == ["11", "22"]


def test_without_comment_as_before(sent):
    response = APIClient().post("/api/callback/request/", {"phone": "0501234567"}, format="json")
    assert response.status_code == 201
    assert sent[0].endswith("Telegram: —")


def test_comment_length_limited(sent):
    response = APIClient().post("/api/callback/request/", {"phone": "0501234567", "comment": "x" * 1001}, format="json")
    assert response.status_code == 400 and not sent


def test_contacts_accept_plain_telegram_names_and_viber_number(django_user_model):
    api = APIClient()
    api.force_authenticate(django_user_model.objects.create_superuser("adm@example.com", "x"))
    body = {"phone": "0501112233", "telegram": "@my_shop", "viber": "050 111 22 33", "support_bot": "t.me/shop_bot?start=site"}
    assert api.patch("/api/callback/shop-settings/", body, format="json").status_code == 200
    public = APIClient().get("/api/callback/site-settings/").json()
    assert public["telegram"] == "https://t.me/my_shop"
    assert public["viber"] == "+380501112233"
    assert public["support_bot"] == "https://t.me/shop_bot?start=site"
    assert api.patch("/api/callback/shop-settings/", {"telegram": "0501112233"}, format="json").json()["telegram"] == (
        "https://t.me/+380501112233"
    )
    assert api.patch("/api/callback/shop-settings/", {"telegram": "javascript:alert(1)"}, format="json").status_code == 400
    assert api.patch("/api/callback/shop-settings/", {"telegram": None, "viber": "", "support_bot": ""}, format="json").status_code == 200
