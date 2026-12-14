"""Проверки Django при запуске (admin, модели, настройки): сервер их делает перед миграцией — пусть ловят тесты."""

from django.core.management import call_command


def test_django_system_checks_pass():
    call_command("check", fail_level="ERROR")
