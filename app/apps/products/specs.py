"""Характеристики товара из текста: «Назва: значення» построчно или таблица, скопированная с сайта производителя."""

import re

MAX_ROWS, MAX_KEY, MAX_VALUE = 80, 100, 255
SEPARATED = re.compile(r"^(?P<key>[^:\t]{1,100}?)\s*(?::|\t+)\s*(?P<value>\S.*)$")


def _blocks(lines: list[str]) -> list[list[str]]:
    blocks, block = [], []
    for line in lines:
        if line.strip():
            block.append(line)
        elif block:
            blocks.append(block)
            block = []
    if block:
        blocks.append(block)
    return blocks


def parse_specs(text: str) -> dict[str, str]:
    """
    → {назва: значення}. Понимает:
    - «Потужність: 24 кВт» или «Потужність<Tab>24 кВт» — по строке на характеристику;
    - таблицу с сайта, где название и значение на соседних строках, а группы («Загальні», «Розміри») —
      без отступа: при отступах строки без отступа считаются заголовками групп и пропускаются.
    """
    lines = (text or "").replace("\r", "").split("\n")
    indented = any(line[:1] in (" ", "\t") and line.strip() for line in lines)
    specs: dict[str, str] = {}

    def add(key: str, value: str):
        key, value = key.strip(" -•*").strip()[:MAX_KEY], value.strip()[:MAX_VALUE]
        if key and value and len(specs) < MAX_ROWS:
            specs.setdefault(key, value)

    for block in _blocks(lines):
        rows = [line for line in block if not indented or line[:1] in (" ", "\t")]
        rows = [line.strip() for line in rows]
        if rows and all(SEPARATED.match(row) for row in rows):
            for row in rows:
                match = SEPARATED.match(row)
                add(match["key"], match["value"])
            continue
        # название и значение на соседних строках; лишняя строка в конце блока — заголовок, пропускаем
        for key, value in zip(rows[0::2], rows[1::2], strict=False):
            add(key, value)
    return specs


def specs_text(attributes: dict | None) -> str:
    """{назва: значення} → «Назва: значення» построчно (для поля в кабинете)."""
    return "\n".join(f"{key}: {value}" for key, value in (attributes or {}).items() if value not in (None, ""))
