import pytest

from app.apps.products.catalog.attributes import extract
from app.apps.products.catalog.services import CategoryResolver, ensure_taxonomy
from app.apps.products.catalog.taxonomy import VERTICALS, classify
from app.apps.products.models import Category


def leaf(text, vertical):
    hit = classify(text, VERTICALS[vertical])
    return hit[1].slug if hit else None


def test_slugs_are_unique_across_verticals():
    slugs = []
    for v in VERTICALS.values():
        slugs += [v.slug, v.other_slug] + [s.slug for s in v.sections] + [lf.slug for _, lf in v.leaves]
    assert len(slugs) == len(set(slugs))


@pytest.mark.parametrize(
    "name, expected",
    [
        ("Змішувач для кухні з високим виливом хром", "zmishuvachi-kukhnia"),
        ("Смеситель для ванны с душем", "zmishuvachi-vanna-dush"),
        ("Змішувач Grohe Eurosmart", "zmishuvachi"),
        ("Картридж для змішувача керамічний 35 мм", "komplektuiuchi-zmishuvachiv"),
        ("Картридж PP 5 мкм 10\"", "kartrydzhi"),
        ("Кран кульовий латунний 1/2\" DN15", "zaporna-armatura"),
        ("Радіаторний кран кутовий 1/2\"", "armatura-radiatoriv"),
        ("Фільтр сітчастий 3/4\"", "armatura-radiatoriv"),
        ("Радіатор сталевий 22 тип 500x1000", "radiatory"),
        ("Котел газовий двоконтурний 24 кВт", "kotly-gazovi"),
        ("Газовий котел BIASI RINNOVA COND 24кВт 24S", "kotly-gazovi"),
        ("Електричний котел Tatra-line Base 7kW TL-F07", "kotly-elektrychni"),
        ("Котел твердопаливний 18 кВт", "kotly-tverdopalyvni"),
        ("Бойлер непрямого нагріву 200 л", "boilery-nepriamoho-nahrivu"),
        ("Бойлер електричний 80 л", "boilery"),
        ("Насос циркуляційний для котла 25-60", "nasosy"),
        ("Труба PPR 20 мм PN20", "truby"),
        ("Кутник PPR 20х90°", "fitynhy"),
        ("Фільтр-глечик 3,5 л", "filtry-hlechyky"),
        ("Система зворотного осмосу 5 ступенів", "osmos"),
        ("Унітаз підвісний з інсталяцією", "unitazy-instaliatsii"),
    ],
)
def test_plumbing_classification(name, expected):
    assert leaf(name, "plumbing") == expected


@pytest.mark.parametrize(
    "name, vertical, expected",
    [
        ("Ключ розвідний 250 мм", "tools", "kliuchi"),
        ("Шуруповерт акумуляторний 18 В", "tools", "dryli-shurupoverty"),
        ("Диск відрізний для болгарки 125 мм", "tools", "dysky-sverdla"),
        ("Набір викруток 6 шт", "tools", "vykrutky-bity"),
        ("Велосипедний шолом з вентиляцією", "bikes", "velo-sholomy"),
        ("Покришка 28\" антипрокол", "bikes", "velo-pokryshky"),
        ("Міський велосипед 28\" рама M", "bikes", "velosypedy-dorosli"),
        ("Дитячий велосипед 16\"", "bikes", "dytiachi-velosypedy"),
        ("Угловой диван Мейсон", "furniture", "divany"),
    ],
)
def test_other_verticals(name, vertical, expected):
    assert leaf(name, vertical) == expected


def test_attributes_from_name():
    attrs = extract('Кран кульовий латунний 1/2" DN15 PN40 хром', "plumbing")
    assert attrs == {"DN": "15", "PN": "40", "Різьба": '1/2"', "Матеріал": "латунь", "Колір": "хром"}
    assert extract("Котел газовий 24 кВт", "plumbing")["Потужність"] == "24 кВт"
    assert extract("Бойлер 80 л", "plumbing")["Об'єм"] == "80 л"
    assert extract("Радіатор алюмінієвий 10 секцій", "plumbing")["Кількість секцій"] == "10"
    assert extract('Велосипед 27,5" рама L', "bikes") == {"Діаметр колеса": '27.5"', "Розмір рами": "L"}


@pytest.mark.django_db
def test_ensure_taxonomy_builds_tree_and_reuses_existing_categories():
    old = Category.objects.create(name="Диваны", slug="divany")
    leaves = ensure_taxonomy(VERTICALS["furniture"])
    old.refresh_from_db()
    assert leaves["divany"].pk == old.pk and old.vertical == "furniture"
    assert old.parent.parent.slug == "mebli" and old.parent.parent.parent is None

    count = Category.objects.count()
    ensure_taxonomy(VERTICALS["furniture"])
    assert Category.objects.count() == count  # повторно не дублирует

    plumbing = ensure_taxonomy(VERTICALS["plumbing"])
    mixer = plumbing["zmishuvachi-kukhnia"]
    assert mixer.vertical == "plumbing" and mixer.parent.slug == "santekhnika"


@pytest.mark.django_db
def test_resolver_only_classifies_for_vertical_nodes():
    leaves = ensure_taxonomy(VERTICALS["plumbing"])
    root = Category.objects.get(slug="santekhnika-ta-opalennia")
    resolver = CategoryResolver(root)
    assert resolver.category_for("Змішувач для кухні") == leaves["zmishuvachi-kukhnia"]
    assert resolver.category_for("Щось незрозуміле") == leaves["santekhnika-inshe"]
    assert resolver.attributes("Кран 1/2\"", params={"Матеріал": "сталь"})["Матеріал"] == "сталь"
    tech = {"Wholesale price@Rate": "46.55", "media.media-item.@url": "https://x", "Article": "A1", "package-contents": "Кран"}
    assert {k for k in resolver.attributes("Кран", params=tech) if k.isascii() or "Комплект" in k} == {"Комплект поставки"}

    fixed = leaves["radiatory"]
    assert CategoryResolver(fixed).category_for("Змішувач для кухні") == fixed  # лист — всё как раньше
    assert CategoryResolver(None).category_for("Змішувач") is None


@pytest.mark.parametrize(
    "name, supplier_category, slug",
    [
        ("Комод 2Д4Ш Фріда Дуб ліворно/Чорний", "Модульні системи", "komody-tumby"),
        ("Комод 2Д4Ш Фріда Дуб ліворно/Чорний", "Дзеркала", "komody-tumby"),
        ("Модульна система Зара", "Модульні системи", "modulni-systemy"),
        ("Люстро Алекса Індастріал / Німфеа Альба", "Дзеркала", "dzerkala"),
        ("Вітрина Лаціо 1Д Сатин", "Вітрини", "vitryny"),
        ("Бар Лаціо Сатин", "Вітрини", "vitryny"),
        ("ТВ-тумба Зара 1.8", "ТВ тумби", "tv-tumby"),
        ("Комод ТВ Лаціо 1.8 Сатин", "ТВ тумби", "tv-tumby"),
        ("Тумба Б'янко Білий / Дуб сонома", "Тумби приліжкові", "komody-tumby"),
        ("Спальня Алекса 4Д Індастріал / Німфеа Альба", "Спальні гарнітури", "spalni-harnitury"),
        ("Туалетка Кім Дуб артизан / Білий", "Туалетні столи", "tualetni-stoly"),
        ("Каркас металевий з ніжками", "Каркаси", "krovat"),
        ("Пенал 2Д Фріда Тоффі", "Фріда Тоффі/Дуб сонома", "shkafy"),
        ("Вішак Амбре Дуб артизан/Антрацит", "Вішаки", "prihozhie"),
        ("Полиця навісна 1.3 Зара", "Полиці", "polytsi"),
        ("Вітальня Дакота", "Вітальні", "gostinye"),
        ("Кухня Адель", "Кухонні гарнітури", "kitchen"),
        ("Агат Кокос", "Матраци", "matrasy-ortopedicheskie"),
        ("Локі", "Дитячі кімнати", "detskaya-mebel"),
    ],
)
def test_svit_mebliv_names(name, supplier_category, slug):
    """Реальные названия svit-mebliv.in.ua: раздел поставщика не перебивает тип товара из названия."""
    section, leaf = classify(f"{name} {supplier_category}", VERTICALS["furniture"])
    assert leaf.slug == slug


@pytest.mark.parametrize(
    "name, supplier_category, slug",
    [
        ("Генератор бензиновий інверторний Vitals IG 3.5b", "Силова техніка / Генератори", "heneratory"),
        ("Генератор дизельний Vitals Master EST 7.0dsat dual power + ATS", "Генератори", "heneratory"),
        ("Портативна зарядна станція Vitals Professional PSG-1800i Plus", "Силова техніка", "zariadni-stantsii"),
        ("Портативна акумуляторна станція Vitals Professional PS 4500qc", "Силова техніка", "zariadni-stantsii"),
        ("Джерело безперебійного живлення Vitals Master UL-1000sp", "Силова техніка / ДБЖ", "invertory-dbzh"),
        ("Батарея акумуляторна Vitals AAGM-12100e", "АКБ для ДБЖ і інверторів", "akumuliatory"),
        ("Батарея акумуляторна Vitals ALFP-12100ab", "АКБ для ДБЖ і інверторів", "akumuliatory"),
        ("Стабілізатор напруги Vitals SRV-2000sv", "Стабілізатори напруги", "stabilizatory"),
        ("Зарядний пристрій Vitals Master DS 12 LFP", "Зарядні пристрої", "zariadni-prystroi"),
        ("Пуско-зарядний пристрій Vitals Master ST-300", "Зарядні пристрої", "zariadni-prystroi"),
    ],
)
def test_vitals_power_names(name, supplier_category, slug):
    """Реальные названия vitals.ua (силова техніка) раскладываются по разделам резервного питания."""
    section, leaf = classify(f"{name} {supplier_category}", VERTICALS["power"])
    assert leaf.slug == slug


@pytest.mark.parametrize(
    ("vertical", "name", "slug"),
    [
        ("power", "Блок автоматичного вводу резерву Vitals ATS 10/230 Генератори", "aksesuary-heneratoriv"),
        ("power", "Кабель керування для паралельної роботи генераторів Vitals", "aksesuary-heneratoriv"),
        ("power", "Літій-залізо-фосфатний Zegor YCB-LFP48-100 5.2 кВт.год", "akumuliatory"),
        ("power", "Перетворювач напруги Zegor DPR-1000 Автономне енергозабезпечення", "invertory-dbzh"),
        ("power", "Карбюратор для DMA/DMM (170F) DG-KB170", "aksesuary-heneratoriv"),
        ("power", "Корпус двигуна 170F (DMA3000/DMM3300) DG-KD01", "aksesuary-heneratoriv"),
        ("power", "Бензиновий генератор 3.3 кВт Zegor DMM-3300", "heneratory"),
        ("tools", "Затискач маси Vitals L170 300A Зварювальне обладнання", "zvariuvannia"),
        ("tools", "Комплект захисного скла для маски зварника Vitals Master 1.0", "zvariuvannia"),
        ("tools", "Магніт для зварювання Стріла Vitals AMW 11кг", "zvariuvannia"),
        ("tools", "Компресор повітряний Vitals GK24.t47-8a Силова техніка", "kompresory"),
        ("tools", "Мотопомпа бензинова Vitals USK 2-30b", "motopompy"),
        ("tools", "Двигyн дизельний Vitals DM 14.0kne", "dvyhuny"),
        ("tools", "Шків на два струмки для валу, діаметром 20,00 для двигуна", "dvyhuny"),
        ("tools", "Віброрейка для бетону бензинова Vitals Master VBF 36-4so", "budivelna-tekhnika"),
        ("tools", "Бензоріз Vitals Master BG 7435wt", "budivelna-tekhnika"),
        ("tools", "Тачка одноколісна 100/180 (п)", "tachky"),
        ("tools", "Клей-піна побутова з трубочкою 750 мл Vitals Fix", "budivelna-khimiia"),
        ("tools", "Герметик акриловий білий 280 мл Vitals Fix", "budivelna-khimiia"),
        ("tools", "Пила ланцюгова акумуляторна Vitals Master AKZ 1835 SmartLine+", "pyly-elektro"),
        ("tools", "Батарея акумуляторна Vitals ASL 1820cs Акумуляторна техніка / Серія М-Type 18", "akumuliatory-zariadni"),
        ("tools", "Зарядний пристрій Vitals 1820n Акумуляторна техніка", "akumuliatory-zariadni"),
        ("tools", "Машина шліфувальна кутова Vitals Master Ls 1290", "bolharky-shlifmashyny"),
        ("tools", "Коса акумуляторна Vitals Master AZT 36540 BL SmartLine+", "sadova-tekhnika"),
        ("tools", "Пилосос будівельний Vitals Master VC 1230", "elektro-inshe"),
        ("tools", "Мийка високого тиску Vitals Master Am 7.5-1600w", "elektro-inshe"),
        ("tools", "Набір мішків паперових для пилососа Vitals", "aksesuary-elektro"),
        ("tools", "Гайкокрут електричний Vitals Master UA 3590GN", "dryli-shurupoverty"),
        ("tools", "Молоток відбійний електричний Vitals Professional At 1765DS", "dryli-shurupoverty"),
        ("tools", "Кейс для дриля-шурупокрута акумуляторного Vitals Master AU 1840", "aksesuary-elektro"),
        ("tools", "Паяльник для пластикових труб Vitals LP 680CC", "instrument-dlia-trub"),
        ("tools", "Гвинтокрут акумуляторний Vitals Master AS 18180 SmartLine+", "dryli-shurupoverty"),
        ("plumbing", "Обігрівач газовий Vitals GH-302", "obihrivachi"),
        ("plumbing", "Електричний тепловентилятор Vitals EH-303", "obihrivachi"),
        ("plumbing", "Ніжка універсальна для обігрівачів Vitals", "obihrivachi"),
    ],
)
def test_vitals_equipment_names(vertical, name, slug):
    assert classify(name, VERTICALS[vertical])[1].slug == slug


@pytest.mark.django_db
def test_power_tree_and_attributes():
    leaves = ensure_taxonomy(VERTICALS["power"])
    assert leaves["heneratory"].parent.parent.slug == "elektryka-i-zhyvlennia"
    assert leaves["elektryka-inshe"].name == "Електрика і резервне живлення: інше"
    assert extract("Генератор бензиновий 3,5 кВт", "power")["Потужність"] == "3.5 кВт"


def test_boilers_are_own_section():
    """«Котли» на главной ведут в раздел с газовыми/электрическими/твердотопливными, а не в общее «Опалення»."""
    sections = {leaf.slug: section.slug for section, leaf in VERTICALS["plumbing"].leaves}
    assert {sections[s] for s in ("kotly-gazovi", "kotly-elektrychni", "kotly-tverdopalyvni", "kotly")} == {
        "kotly-opalennia"
    }
    assert sections["radiatory"] == "opalennia"
