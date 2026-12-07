from app.apps.imports.services import shop_name


def test_shop_name_drops_wholesale_box_code():
    assert shop_name("Муфта 75 {32/8}") == "Муфта 75"
    assert shop_name('Різьблення Ду 50 (2") {100}') == 'Різьблення Ду 50 (2")'
    assert shop_name("Змішувач {чорний}") == "Змішувач {чорний}"
    assert shop_name("{10/1}") == "{10/1}"
