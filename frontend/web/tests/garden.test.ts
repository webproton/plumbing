import { describe, expect, it } from "vitest";

import { calculateGarden, lawnMinutes, parseHose, tubeStep, type GardenInput } from "~/lib/calc/garden";
import { CROPS, GARDEN_TEMPLATES, GARDEN_TEXT } from "~/lib/calc/garden.content";

const base: GardenInput = { source: "mains", distance: 20, bedLength: 10, areas: {} };

describe("полив: розрахунок", () => {
  it("10 м² томатів на грядці 10 м: дві лінії по 70 см, крок 30 см, 50 л на день", () => {
    const r = calculateGarden({ ...base, areas: { tomato: 10 } }, CROPS);
    expect(r.lines).toBe(2);
    expect(r.tube).toEqual({ 30: 15 });
    expect(r.emitters).toBe(48);
    expect(r.dripLitres).toBe(50);
    expect(r.zones).toBe(1);
    expect(r.barrel).toBe(100);
    expect(r.hose).toBe(20);
  });

  it("огірки й полуниця — трубка з кроком 20 см, окремо від томатів", () => {
    const r = calculateGarden({ ...base, areas: { tomato: 10, cucumber: 10, strawberry: 10 } }, CROPS);
    expect(Object.keys(r.tube).sort()).toEqual(["20", "30"]);
    expect(r.tubeTotal).toBe(r.tube[20] + r.tube[30]);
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
  it("крок трубки", () => {
    expect(tubeStep("Крапельна трубка EVCI 16 мм 3 бар 200 м 20 см")).toBe(20);
    expect(tubeStep("Капельная трубка EVCI 16 мм 3 бар 200 м 25 см")).toBe(25);
    expect(tubeStep("Крапельна трубка EVCI 16 мм 3 бар 100 м")).toBe(30);
    expect(tubeStep("Кран стартовий для крапельної трубки SL 011-3")).toBeNull();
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
