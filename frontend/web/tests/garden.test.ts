import { describe, expect, it } from "vitest";

import { calculateGarden, defaultStep, dripperLph, lawnMinutes, lineOf, parseHose, pipeMm, type GardenInput } from "~/lib/calc/garden";
import { CROPS, GARDEN_TEMPLATES, GARDEN_TEXT } from "~/lib/calc/garden.content";

const base: GardenInput = { source: "mains", line: "auto", distance: 20, bedLength: 10, areas: {} };

describe("полив: розрахунок", () => {
  it("10 м² томатів на грядці 10 м: дві лінії по 70 см, крок 30 см, 50 л на день", () => {
    const r = calculateGarden({ ...base, areas: { tomato: 10 } }, CROPS);
    expect(r.lines).toBe(2);
    expect(r.tube).toEqual({ "tube:30": 15 });
    expect(r.emitters).toBe(48);
    expect(r.dripLitres).toBe(50);
    expect(r.zones).toBe(1);
    expect(r.barrel).toBe(100);
    expect(r.hose).toBe(20);
  });

  it("огірки й полуниця — трубка з кроком 20 см, окремо від томатів", () => {
    const r = calculateGarden({ ...base, areas: { tomato: 10, cucumber: 10, strawberry: 10 } }, CROPS);
    expect(Object.keys(r.tube).sort()).toEqual(["tube:20", "tube:30"]);
    expect(r.tubeTotal).toBe(r.tube["tube:20"] + r.tube["tube:30"]);
  });

  it("дерева — по дві крапельниці, газон — дощувачі; трубки немає", () => {
    const r = calculateGarden({ ...base, areas: { trees: 5, lawn: 40 } }, CROPS);
    expect(r.tubeTotal).toBe(0);
    expect(r.treeDrippers).toBe(10);
    expect(r.sprinklers).toBe(1);
    expect(r.impulse).toBe(false);
    expect(r.lawnLitres).toBe(200);
    expect(lawnMinutes(r)).toBe(20);
  });

  it("великий газон — імпульсні дощувачі", () => {
    const r = calculateGarden({ ...base, areas: { lawn: 400 } }, CROPS);
    expect(r.impulse).toBe(true);
    expect(r.sprinklers).toBe(3);
  });

  it("бочка не тягне багато крапельниць — полив чергами, шланг не потрібен", () => {
    const r = calculateGarden({ ...base, source: "barrel", areas: { tomato: 30, cucumber: 30 } }, CROPS);
    expect(r.flow).toBeGreaterThan(300);
    expect(r.zones).toBeGreaterThan(1);
    expect(r.hose).toBe(0);
  });

  it("радимо під культуру: картопля — стрічка, кабачки — сліпа трубка з крапельницею біля кожного куща", () => {
    const r = calculateGarden({ ...base, areas: { potato: 70, squash: 24 } }, CROPS);
    expect(r.beds.map((b) => [b.id, b.kind, b.step])).toEqual([["potato", "tape", 30], ["squash", "pe", 80]]);
    expect(r.tapeLines).toBe(10);
    expect(r.drippers).toBe(25);
    expect(r.emitters).toBe(333);
  });

  it("один тип на весь город: крок — найближчий із тих, що продаються; у сліпій — відстань між рослинами", () => {
    const tape = calculateGarden({ ...base, line: "tape", areas: { berries: 15 } }, CROPS);
    expect(tape.beds[0]).toMatchObject({ kind: "tape", step: 30 });
    expect(defaultStep(CROPS.tomato, "pe")).toBe(40);
    expect(defaultStep(CROPS.berries, "slot")).toBe(30);
  });

  it("свій вибір для культури важливіший за загальний; довгий ряд для щілинної — попередження", () => {
    const r = calculateGarden(
      { ...base, line: "tube", bedLength: 60, areas: { tomato: 84, cucumber: 42 }, picks: { cucumber: { kind: "slot", step: 10 } } },
      CROPS,
    );
    const [tomato, cucumber] = r.beds;
    expect(tomato).toMatchObject({ kind: "tube", step: 30, tooLong: false });
    expect(cucumber).toMatchObject({ kind: "slot", step: 10, tooLong: true });
    expect(r.flow).toBe(400 * 2 + 600 * 1); // 400 емітерів трубки по 2 л/год + 600 щілин по 1 л/год
    expect(r.headerMm).toBe(25);
  });

  it("нічого не вибрано — нулі, без ділення на нуль", () => {
    const r = calculateGarden(base, CROPS);
    expect(r).toMatchObject({ tubeTotal: 0, lines: 0, flow: 0, zones: 0, minutes: 0, barrel: 0, hose: 0 });
  });

  it("кожен шаблон дає відповідь", () => {
    for (const t of GARDEN_TEMPLATES) {
      const r = calculateGarden(t.input, CROPS);
      expect(r.dripLitres + r.lawnLitres, t.id).toBeGreaterThan(0);
      for (const id of Object.keys(t.input.areas)) expect(CROPS[id], id).toBeDefined();
    }
  });
});

describe("полив: товари з назви", () => {
  it("тип лінії й крок", () => {
    expect(lineOf("Крапельна трубка EVCI 16 мм 3 бар 200 м 20 см")).toEqual({ kind: "tube", step: 20 });
    expect(lineOf("Капельная трубка EVCI 16 мм 3 бар 200 м 25 см")).toEqual({ kind: "tube", step: 25 });
    expect(lineOf("Крапельна трубка EVCI 16 мм 3 бар 100 м")).toEqual({ kind: "tube", step: 30 });
    expect(lineOf("Трубка багаторічна EVCI з емітером Ø 16 мм 33см 2л/год")).toEqual({ kind: "tube", step: 33 });
    expect(lineOf("Стрічка Garden Drip емітерна 8 mil 10см 1.38 л/год.")).toEqual({ kind: "tape", step: 10 });
    expect(lineOf("Трубка багаторічна EVCI (сліпа) Ø 16 мм")).toEqual({ kind: "pe", step: 0 });
    expect(lineOf("Стрічка Golden ТУМАН Ø25, 100 м товщ.0,2мм")).toBeNull();
    expect(lineOf("Кран стартовий для крапельної трубки SL 011-3")).toBeNull();
    expect(lineOf("SL-020 Заглушка для багаторічної трубки Ø16 (КРАТНО ПАЧЦІ)")).toBeNull();
  });

  it("магістраль і крапельниці", () => {
    expect(pipeMm("Поліетиленова труба Stream Plastic PN6 Ø16 мм x 1,5 мм (бухта 200 м)")).toBe(16);
    expect(dripperLph("Крапельниця компенсована SantehPlast 5 л/год SL 015(5л)")).toBe(5);
    expect(dripperLph("Крапельниця регульована. витрата 0-70 л/год (синя)")).toBeNull();
  });

  it("шланг: діаметр і бухта", () => {
    expect(parseHose('Шланг для поливу EVCI METEOR ф3/4"x1.5 мм, L= 30 м')).toEqual({ inch: "3/4", length: 30 });
    expect(parseHose('Шланг для поливу AVCI Агат ф1/2"x12.5 мм, L= 20 м')).toEqual({ inch: "1/2", length: 20 });
    expect(parseHose("Шланг поливальний розтяжний з пістолетом 15м (UKR-051)")).toBeNull();
    expect(parseHose('Шланг для поливу Evci Plastik Sunny ПВХ Ø 1/2", тришаровий, армований, бухта 50 м')).toBeNull();
  });
});

describe("полив: тексти", () => {
  it("укр. і рус. мають однакові ключі, у культур — обидві мови", () => {
    expect(Object.keys(GARDEN_TEXT.ru).sort()).toEqual(Object.keys(GARDEN_TEXT.uk).sort());
    for (const c of Object.values(CROPS)) {
      expect(c.name.uk && c.name.ru && c.note.uk && c.note.ru).toBeTruthy();
    }
  });
});
