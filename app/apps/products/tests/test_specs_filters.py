"""Фильтры по характеристикам для всех групп: общие названия вместо названий поставщиков, значения из названия,
диапазоны мощности и ёмкости (электро — владелец, 14.12)."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from app.apps.products.catalog import specs
from app.apps.products.catalog.facets import attribute_values
from app.apps.products.models import Category, Product, ProductVariant


@pytest.fixture(autouse=True)
def _no_cache():
    cache.clear()


@pytest.mark.parametrize(
    "name, attributes, vertical, expected",
    [
        # одна мощность у трёх поставщиков записана по-разному
        ("Генератор X", {"Номінальна потужність (бензин)": "3.5 кВТ"}, "power", {"Потужність": "3.5 кВт"}),
        ("Генератор Y", {"Робоча потужність": "3000Вт"}, "power", {"Потужність": "3 кВт"}),
        ("Пила Z", {"Номінальна потужність, кВт": "0,6"}, "tools", {"Потужність": "600 Вт"}),
        ("Тример", {"Потужність, Вт": "85"}, "tools", {"Потужність": "85 Вт"}),
        # ёмкость станции: Вт·год, кВт.год, вольты × ампер-часы; «кВт.год» в названии — не мощность
        ("Станція", {"Номінальна ємність батареї": "1310Вт-год"}, "power", {"Ємність": "1.31 кВт·год"}),
        ("Батарея Zegor 5.2 кВт.год", {}, "power", {"Ємність": "5.2 кВт·год"}),
        ("Батарея", {"Номінальна потужність (кВт)": "51.2В/100А*год"}, "power", {"Ємність": "5.12 кВт·год"}),
        ("Генератор інверторний 3,5 кВт", {}, "power", {"Потужність": "3.5 кВт", "Тип генератора": "Інверторний"}),
        ("Автоматичний вимикач VIKO 2 полюса 25А С 4,5", {}, "power", {"Струм": "25 А", "Полюси": "2P"}),
        ("Кабель ВВГнг-П 3х2,5 GAL 100 м", {}, "power", {"Переріз": "3×2,5 мм²", "Довжина": "100 м"}),
        ("Трійник Valrom ф110мм x50мм x45°", {}, "plumbing", {"Діаметр": "110 мм", "Кут": "45°"}),
        ("Шафа Лілея 4Д (1800) Артвуд світлий", {}, "furniture", {"Дверей": "4", "Ширина": "180 см", "Колір / декор": "Артвуд"}),
    ],
)  # fmt: skip
def test_values_from_attributes_and_name(name, attributes, vertical, expected):
    assert expected.items() <= attribute_values(attributes, name, vertical).items()


def test_supplier_raw_values_under_our_names_are_ignored():
    got = attribute_values(
        {"Тип двигуна": "Honda GX200", "Напруга акумулятора": "25 В", "Напруга живлення, В": "18"}, "Пила", "tools"
    )
    assert "Двигун" not in got and got["Напруга"] == "18 В"


def test_buckets():
    assert specs.bucket("Потужність", "3.5 кВт") == "3–5 кВт"
    assert specs.bucket("Ємність", "655 Вт·год") == "500–1000 Вт·год"
    assert specs.bucket("Різьба", '1/2"') is None


def _add(category, name, **attributes):
    product = Product.objects.create(name=name, category=category)
    ProductVariant.objects.create(product=product, variant_name=name, price=100, available=True, attributes=attributes)
    return product


@pytest.mark.django_db
def test_station_filters_power_and_capacity_ranges():
    stations = Category.objects.create(name="Зарядні станції", vertical="power")
    made = [
        _add(stations, f"Станція {i}", **{"Номінальна потужність інвектора": f"{w}Вт", "Номінальна ємність батареї": f"{wh}Вт-год"})
        for i, (w, wh) in enumerate([(300, 250), (600, 650), (1000, 1100), (1200, 1300), (1800, 2000), (2400, 2600), (3600, 3800), (500, 400)])
    ]  # fmt: skip
    api = APIClient()
    data = api.get(f"/api/category/{stations.slug}/facets/").json()
    names = [a["name"] for a in data["attributes"]]
    assert names[:2] == ["Потужність", "Ємність"]  # главное для станций — первыми
    power = [v["value"] for v in data["attributes"][0]["values"]]
    assert power == ["до 500 Вт", "500 Вт – 1 кВт", "1–2 кВт", "2–3 кВт", "3–5 кВт"]  # больше 6 значений — диапазоны

    got = api.get("/api/products/", {"category": stations.slug, "attr": "Потужність:1–2 кВт"}).json()
    found = {p["name"] for p in (got["results"] if isinstance(got, dict) else got)}
    assert found == {made[2].name, made[3].name, made[4].name}
