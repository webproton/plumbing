"""Характеристики для фильтров каталога: общие названия вместо названий каждого поставщика + то, что видно из названия.

У поставщиков одна и та же характеристика называется по-разному («Номінальна потужність (бензин)», «Робоча
потужність», «Потужність, Вт») и записана по-разному («3000 Вт», «3.0 кВТ», «3000»). Здесь всё сводится к одному
фильтру с одинаковыми значениями. Чего нет в характеристиках — берём из названия товара («Генератор 3,5 кВт»,
«Автоматичний вимикач 2 полюса 25А», «Шафа 4Д (1800)»). В базе ничего не меняется: считается при показе фильтров.

Числовые фильтры (мощность, ёмкость), где значений слишком много, показываются диапазонами — см. BUCKETS.
"""

import re

N = r"(\d+(?:[.,]\d+)?)"


def _f(text: str) -> float:
    return float(text.replace(",", "."))


def _g(value: float) -> str:
    """3.0 → «3», 3.50 → «3.5»."""
    return f"{round(value, 2):g}"


# ---------- мощность ----------

POWER_KEYS = (
    "Номінальна потужність (бензин)", "Номінальна потужність (дизель)", "Робоча потужність",
    "Номінальна потужність інвектора", "Номінальна потужність інвертора", "Номінальна потужність (кВт)",
    "Номінальна потужність, кВт", "Номінальна потужність, Вт", "Номінальна потужність", "Потужність, Вт",
    "Потужність, кВт", "Потужність",
)  # fmt: skip
_POWER = re.compile(N + r"\s*(квт|kw|вт|w)(?![\w·.*/-]*\s*(?:год|h\b))", re.I)
_HOURS = re.compile(r"год|\bh\b|wh|а\*|а·", re.I)


def _watts(text: str, key: str = "") -> float | None:
    """«3.5 кВТ», «3000 Вт», «3000» (в ключе «, Вт») → ватты. Ёмкость («кВт·год») — не мощность."""
    text = str(text)
    if m := _POWER.search(text):
        value = _f(m.group(1)) * (1000 if m.group(2).lower() in ("квт", "kw") else 1)
    elif (m := re.fullmatch(r"\s*" + N + r"\s*", text)) and not _HOURS.search(key):
        number = _f(m.group(1))
        if re.search(r"квт|kw", key, re.I):
            value = number * 1000
        elif re.search(r"вт\b|\bw\b", key, re.I):
            value = number
        else:  # без единиц: «3.5» — киловатты, «800» — ватты
            value = number * (1000 if number < 100 else 1)
    else:
        return None
    if value < 30:  # «5.5 Вт» у генератора — это кВт, перепутанные поставщиком
        value *= 1000
    return value if 0 < value < 1_000_000 else None


def power_label(watts: float) -> str:
    return f"{_g(watts / 1000)} кВт" if watts >= 1000 else f"{_g(watts)} Вт"


# ---------- ёмкость в Вт·год (зарядные станции, аккумуляторы ДБЖ) ----------

ENERGY_KEYS = (
    "Номінальна ємність батареї",
    "Накопичення енергії, Вт·год",
    "Ємність батареї",
    "Номінальна потужність (кВт)",
)
_ENERGY = re.compile(N + r"\s*(квт|kw|вт|w)[\s.\-·*]*(?:год|h\b)", re.I)
_VAH = re.compile(N + r"\s*[вv]\s*/\s*" + N + r"\s*(?:а|a)", re.I)


def _watt_hours(text: str, key: str = "") -> float | None:
    text = str(text)
    if m := _ENERGY.search(text):
        value = _f(m.group(1)) * (1000 if m.group(2).lower() in ("квт", "kw") else 1)
    elif m := _VAH.search(text):  # «51.2В/100А*год» → 5120 Вт·год
        value = _f(m.group(1)) * _f(m.group(2))
    elif (m := re.fullmatch(r"\s*" + N + r"\s*", text)) and "Вт·год" in key:
        value = _f(m.group(1))
    else:
        return None
    return value if 10 < value < 200_000 else None


def energy_label(wh: float) -> str:
    return f"{_g(wh / 1000)} кВт·год" if wh >= 1000 else f"{_g(wh)} Вт·год"


# ---------- диапазоны ----------

# (верхняя граница, подпись); значений больше MAX_EXACT — показываем диапазоны
MAX_EXACT = 6
BUCKETS = {
    "Потужність": (
        (500, "до 500 Вт"), (1000, "500 Вт – 1 кВт"), (2000, "1–2 кВт"), (3000, "2–3 кВт"), (5000, "3–5 кВт"),
        (8000, "5–8 кВт"), (12000, "8–12 кВт"), (20000, "12–20 кВт"), (30000, "20–30 кВт"), (None, "понад 30 кВт"),
    ),
    "Ємність": (
        (500, "до 500 Вт·год"), (1000, "500–1000 Вт·год"), (2000, "1–2 кВт·год"), (3000, "2–3 кВт·год"),
        (5000, "3–5 кВт·год"), (10000, "5–10 кВт·год"), (None, "понад 10 кВт·год"),
    ),
    "Сонячна панель": ((201, "до 200 Вт"), (501, "200–500 Вт"), (1001, "500–1000 Вт"), (None, "понад 1000 Вт")),
}  # fmt: skip
_AMOUNT = {"Потужність": _watts, "Ємність": _watt_hours}


def amount(name: str, label: str) -> float | None:
    """Число для сортировки: «3.5 кВт» → 3500, «25 А» → 25, «1/2"» → 0.5."""
    if name in _AMOUNT:
        return _AMOUNT[name](label)
    if m := re.match(r"\s*(\d+)\s+(\d)/(\d)", label):
        return int(m.group(1)) + int(m.group(2)) / int(m.group(3))
    if m := re.match(r"\s*(\d)/(\d)", label):
        return int(m.group(1)) / int(m.group(2))
    if m := re.match(r"\s*(до\s+)?" + N, label):  # «до 100 Вт» — тоже число, чуть меньше «100 Вт»
        return _f(m.group(2)) - (0.01 if m.group(1) else 0)
    return None


def bucket(name: str, label: str) -> str | None:
    value = amount(name, label)
    if name not in BUCKETS or value is None:
        return None
    return next(text for top, text in BUCKETS[name] if top is None or value < top)


def bucket_order(name: str, text: str) -> int:
    return next((i for i, (_top, label) in enumerate(BUCKETS.get(name, ())) if label == text), 99)


# ---------- значения из характеристик поставщиков ----------

VOLTAGE_KEYS = (
    "Напруга живлення, В", "Номінальна напруга живлення, В", "Номінальна напруга АКБ, В",
    "Номінальна напруга акумулятора, В", "Номінальна постійна напруга, В", "Номінальна напруга постійного струму, В",
    "Номінальна напруга, В", "Напруга, В", "Напруга акумулятора",
)  # fmt: skip
# Только из specs: свои значения поставщиков под этими названиями («Двигун: Honda GX200») в фильтр не берём
DERIVED_ONLY = frozenset({
    "Ємність", "Живлення", "Напруга", "Ємність, А·год", "Тип генератора", "Двигун", "Тип батареї", "Фази", "Запуск",
    "Патрон", "Довжина шини", "Струм", "Полюси", "Модулів", "Переріз", "Гнізд", "Клавіш", "Довжина", "Кут",
    "Колір / декор", "Ширина", "Дверей", "Шухляд",
    "Особливості", "Розеток 230 В", "USB-C", "Сонячна панель", "Час зарядки",
})  # fmt: skip


def _first(attributes: dict, keys) -> tuple[str, str] | None:
    for key in keys:
        value = attributes.get(key)
        if value not in (None, ""):
            return key, str(value)
    return None


def _voltage(text: str) -> str | None:
    if m := re.match(r"\s*" + N, str(text)):
        value = _f(m.group(1))
        if 3 <= value <= 400:
            return f"{_g(value)} В"
    return None


def from_attributes(a: dict) -> dict[str, str]:
    found: dict[str, str] = {}
    # мощность — только номинальная/рабочая (POWER_KEYS); пиковая и мощность двигателя — не то, что выбирают
    if hit := _first(a, POWER_KEYS):
        if (watts := _watts(hit[1], hit[0])) and not _HOURS.search(hit[1]):
            found["Потужність"] = power_label(watts)
    for key in ENERGY_KEYS:
        if a.get(key) not in (None, "") and (wh := _watt_hours(a[key], key)):
            found["Ємність"] = energy_label(wh)
            break
    if hit := _first(a, ("Ємність, А·год", "Ємність акумулятора, А·год", "Ємність акумулятора")):
        if m := re.match(r"\s*" + N, hit[1]):
            found["Ємність, А·год"] = f"{_g(_f(m.group(1)))} А·год"
    if hit := _first(a, VOLTAGE_KEYS):
        if volts := _voltage(hit[1]):
            found["Напруга"] = volts
    if hit := _first(a, ("Тип двигуна",)):
        low = hit[1].lower()
        if "безщітк" in low or "безщетк" in low:
            found["Двигун"] = "Безщітковий"
        elif "щітк" in low or "щетк" in low or "колектор" in low:
            found["Двигун"] = "Щітковий"
    if hit := _first(a, ("Тип батареї", "Тип акумулятора")):
        if label := _battery(hit[1]):
            found["Тип батареї"] = label
    if hit := _first(a, ("Кількість фаз",)):
        low = hit[1].lower()
        one, three = bool(re.search(r"одно|^1$", low)), bool(re.search(r"тр[иь]|^3$", low))
        if one or three:
            found["Фази"] = "Одно- і трифазний" if one and three else ("Трифазний" if three else "Однофазний")
    if hit := _first(a, ("Тип генератора",)):
        low = hit[1].lower()
        if "інвертор" in low or "инвертор" in low:
            found["Тип генератора"] = "Інверторний"
        elif "avr" in low or "звичайн" in low:
            found["Тип генератора"] = "Звичайний (AVR)"
    if hit := _first(a, ("Система запуску",)):
        low = hit[1].lower()
        electric, manual = "елект" in low or "электр" in low, "ручн" in low
        if electric or manual:
            found["Запуск"] = (
                "Ручний + електростартер" if electric and manual else ("Електростартер" if electric else "Ручний")
            )
    if hit := _first(a, ("Тип палива",)):
        low = hit[1].lower()
        found["Живлення"] = "Бензин / газ" if "газ" in low else ("Дизель" if "дизел" in low else "Бензин")
    if hit := _first(a, ("Тип патрона",)):
        if label := _chuck(hit[1]):
            found["Патрон"] = label
    if hit := _first(a, ("Довжина шини, дюйм (см)", "Довжина шини")):
        if m := re.search(r"\((\d+)\)", hit[1]):
            cm = int(m.group(1))
            found["Довжина шини"] = f"{cm // 10 if cm > 100 else cm} см"
    for key, value in station(a).items():
        found.setdefault(key, value)
    return found


# ---------- зарядные станции: порты, розетки, солнечные панели (владелец, 14.12) ----------

_EMPTY = re.compile(r"^\s*(?:[-–—]|ні|нет|немає|no|0)?\s*$", re.I)
_WATTS_IN = re.compile(r"(\d+(?:[.,]\d+)?)\s*вт(?![\w·/-]*\s*год)", re.I)


def _max_watts(values) -> float | None:
    found = [_f(m.group(1)) for v in values for m in _WATTS_IN.finditer(str(v))]
    return max(found) if found else None


def _filled(a: dict, rx: str, exclude: str = r"$^"):
    """Непустые значения характеристик, чьё название подходит под rx («-» поставщики пишут, когда порта нет)."""
    return [
        str(v) for k, v in a.items()
        if re.search(rx, k, re.I) and not re.search(exclude, k, re.I) and v not in (None, "") and not _EMPTY.match(str(v))
    ]  # fmt: skip


def station(a: dict) -> dict:
    """Характеристики станций Vitals и Zegor: у каждого свои названия портов."""
    if not any(re.search(r"usb|xt60|dc55|розетк|прикурювач|сонячн|mppt|синусоїд", k, re.I) for k in a):
        return {}
    found: dict = {}
    # мощность и ёмкость в «вложенных» названиях Vitals: «- номінальна у безперервному режимі: 1800»
    if (hit := _first(a, ("- номінальна у безперервному режимі",))) and (watts := _watts(hit[1], "Вт")):
        found["Потужність"] = power_label(watts)
    for key in ("- ємність, А·год (Вт·год)", "Ємність, А·год (Вт·год/мАг)", "Ємність, А·год (Вт·год)"):
        if (m := re.search(r"\(\s*(\d+(?:[.,]\d+)?)", str(a.get(key) or ""))) and _f(m.group(1)) > 50:
            found["Ємність"] = energy_label(_f(m.group(1)))
            break
    # розетки 230 В: «2 розетки» или «…1000Вт (макс.)*2»
    sockets = None
    if hit := _first(a, ("Тип та номінальні параметри вихідних портів змінного струму:",)):
        if m := re.search(r"(\d+)\s*розет", hit[1]):
            sockets = int(m.group(1))
    elif hit := _first(a, ("Вихід змінного струму",)):
        m = re.search(r"[*×x]\s*(\d)\s*$", hit[1].strip())
        sockets = int(m.group(1)) if m else 1
    if sockets:
        found["Розеток 230 В"] = str(sockets)
    if usb_c := _max_watts(_filled(a, r"usb-?c|type-?c", r"вхідн|від мережі")):
        found["USB-C"] = f"до {_g(usb_c)} Вт"
    solar = _max_watts(_filled(a, r"сонячн|mppt|вхід xt60"))
    if solar:
        found["Сонячна панель"] = f"до {_g(solar)} Вт"
    hours = None
    if hit := _first(a, ("Проєктний час повного заряджання батареї, год", "Час зарядки")):
        if m := re.search(r"(\d+(?:[.,]\d+)?)", hit[1]):
            hours = _f(m.group(1))
            found["Час зарядки"] = "до 1.5 год" if hours <= 1.5 else ("1.5–3 год" if hours <= 3 else "понад 3 год")
    features = []
    if solar:
        features.append("Заряджання від сонячних панелей")
    if _filled(a, r"бездротов"):
        features.append("Бездротова зарядка телефону")
    if any(re.search(r"чист\w*\s+синус", f"{k} {v}", re.I) for k, v in a.items() if v and not _EMPTY.match(str(v))):
        features.append("Чиста синусоїда")
    if hours is not None and hours <= 1.5:
        features.append("Швидка зарядка (до 1.5 год)")
    if _filled(a, r"прикурювач"):
        features.append("Автомобільний вихід 12 В")
    if any(re.search(r"ups|дбж|безперебійн", f"{k} {v}", re.I) for k, v in a.items()):
        features.append("Режим ДБЖ (UPS)")
    if features:
        found["Особливості"] = features
    return found


def _battery(text: str) -> str | None:
    low = text.lower()
    if re.search(r"lifepo|lfp|залізо-?фосфат", low):
        return "LiFePO4"
    if re.search(r"li.?ion|літій-?іон|литий-?ион", low):
        return "Li-ion"
    if "agm" in low:
        return "AGM"
    if re.search(r"\bgel\b|гел", low):
        return "Гелевий"
    return None


def _chuck(text: str) -> str | None:
    low = text.lower()
    if re.search(r"sds.?max", low):
        return "SDS-max"
    if re.search(r"sds.?plus", low):
        return "SDS-plus"
    if m := re.search(r"квадрат\s*(\d/\d)", low):
        return f'Квадрат {m.group(1)}"'
    if re.search(r"hex|шестигран", low):
        return "HEX"
    if "швидкозат" in low or "быстрозаж" in low:
        return "Швидкозатискний"
    return None


# ---------- значения из названия ----------

_ELECTRIC_SWITCH = re.compile(r"автомат|диференц|вимикач навантаж|узо|пзв|контактор|реле", re.I)
_DECORS = (
    "дуб", "сосна", "горіх", "артвуд", "антрацит", "білий", "чорний", "венге", "вільха", "бук", "ясен", "графіт",
    "сірий", "бетон", "індастріал", "кашемір", "шифер", "каштан", "мармур", "сонома", "крафт",
)  # fmt: skip


def from_name(name: str, vertical: str) -> dict[str, str]:
    low = name.lower()
    found: dict[str, str] = {}
    if vertical in ("power", "tools", "plumbing"):
        if (m := _POWER.search(name)) and (watts := _watts(m.group(0))):
            found["Потужність"] = power_label(watts)
        if (m := _ENERGY.search(name)) and (wh := _watt_hours(m.group(0))):
            found["Ємність"] = energy_label(wh)
    if vertical in ("power", "tools"):
        if m := re.search(N + r"\s*(?:а·?год|а\*год|агод|ah)\b", low):
            found["Ємність, А·год"] = f"{_g(_f(m.group(1)))} А·год"
        if m := re.search(r"(?<![\d.,])(12|18|20|24|36|40|48|51[.,]2)\s?(?:в|v)\b", low):
            found["Напруга"] = f"{m.group(1).replace(',', '.')} В"
        if label := _battery(name):
            found["Тип батареї"] = label
        if re.search(r"\bbl\b", low):
            found["Двигун"] = "Безщітковий"
        if "інвертор" in low and re.search(r"генератор", low):
            found["Тип генератора"] = "Інверторний"
        if re.search(r"трифаз|трьохфаз|3-?фаз", low):
            found["Фази"] = "Трифазний"
        # чем работает инструмент или генератор
        if re.search(
            r"генератор|двигун|пила|коса|газонокос|культиват|шліф|болгар|дрил|шуруп|гвинтокрут|перфорат"
            r"|рубан|фрезер|міксер|кущоріз|обприск|повітродув|компрес|мийк|лобзик|гайковерт",
            low,
        ):
            if "дизел" in low:
                found["Живлення"] = "Дизель"
            elif "бензин" in low:
                found["Живлення"] = "Бензин"
            elif "акумулятор" in low or "аккумулятор" in low:
                found["Живлення"] = "Акумулятор"
            elif "Потужність" in found or "електрич" in low or "мережев" in low:
                found["Живлення"] = "Від мережі"
        if _ELECTRIC_SWITCH.search(low):
            if m := re.search(r"(?<![\d.,])(\d{1,3})\s?[аa](?![а-яіїєa-z])", low):
                found["Струм"] = f"{m.group(1)} А"
            if m := re.search(r"(\d)\s?(?:полюс|p\b|р\b)", low):
                found["Полюси"] = f"{m.group(1)}P"
        if m := re.search(r"(\d{1,3})\s?модул", low):
            found["Модулів"] = m.group(1)
        if m := re.search(r"(?<![\d.,])([1-5])\s?[хx]\s?(\d{1,2}(?:[.,]\d+)?)(?![\d])(?!\s?(?:мм|mm)\b)", low):
            if re.search(r"\bкабель\b|\bпровід\b|\bпровод\b|шввп|ввг|пвс", low):
                found["Переріз"] = f"{m.group(1)}×{m.group(2).replace('.', ',')} мм²"
        if m := re.search(r"(\d)\s?(?:гнізд|розет)|/(\d)/|\b(\d)\s?/\s?\d+(?:[.,]\d)?\s?м\b", low):
            if re.search(r"подовжувач|колодк|фільтр мереж", low):
                found["Гнізд"] = next(g for g in m.groups() if g)
        if m := re.search(r"(\d)\s?клавіш", low):
            found["Клавіш"] = m.group(1)
    if vertical in ("plumbing", "power"):
        if m := re.search(r"(?:l\s?=\s?)?(?<![\d.,×x*х])(\d+(?:[.,]\d+)?)\s?м(?![а-яіїєa-z0-9²³])", low):
            if re.search(r"шланг|труб|кабель|провід|подовжувач|стрічк|рукав", low):
                found["Довжина"] = f"{_g(_f(m.group(1)))} м"
    if vertical == "plumbing":
        if m := re.search(r"(?:\bф|ø|⌀|\bd)\s?(\d{2,3})(?:[.,]\d)?\s?(?:мм|mm|х|x|\b)", low) or re.search(
            r"(?<![\d.,×x*х/])(\d{2,3})\s?(?:мм|mm)\b", low
        ):
            if int(m.group(1)):
                found["Діаметр"] = f"{int(m.group(1))} мм"
        if m := re.search(r"(\d{2})\s?°", low):
            found["Кут"] = f"{m.group(1)}°"
    if vertical == "furniture":
        if decor := next((d for d in _DECORS if re.search(r"(?<![а-яіїє])" + d, low)), None):
            found["Колір / декор"] = decor.capitalize()
        if m := re.search(r"(?<![\w])(\d)\s?дз?(?![а-яіїє])", low):
            found["Дверей"] = m.group(1)
        if m := re.search(r"(?<![\w])(\d)\s?ш(?![а-яіїє])", low):
            found["Шухляд"] = m.group(1)
        if m := re.search(r"\((\d{3,4})\)", low):
            found["Ширина"] = f"{int(m.group(1)) // 10} см"
        elif m := re.search(r"(?<![\d.,])(\d{2,3})\s?[хx]\s?\d{2,3}", low):
            found["Ширина"] = f"{m.group(1)} см"
        elif "ліжк" in low and (m := re.search(r"(?<![\d.,])([01])[.,](\d)(?![\d])", low)):
            found["Ширина"] = f"{int(m.group(1)) * 100 + int(m.group(2)) * 10} см"
    return found
