import { describe, expect, it } from "vitest";

import { parseSection, parseSteel, realWatts, roomLoss, steelLength, type Room } from "~/lib/calc/radiators";
import { ROOM_TEMPLATES } from "~/lib/calc/radiators.content";

const flat: Room = { ...ROOM_TEMPLATES[0].room, outdoor: -23, indoor: 20 };

describe("радіатори", () => {
  it("комната 18 м² в панельке: пример из FAQ — 8–11 секций", () => {
    const { need, total, walls, windows, air } = roomLoss(flat);
    expect(Math.abs(walls + windows + air - total)).toBeLessThanOrEqual(2);
    const sections = Math.ceil(need / realWatts(175, 70, flat.water, flat.indoor));
    expect(sections).toBeGreaterThanOrEqual(8);
    expect(sections).toBeLessThanOrEqual(11);
  });

  it("угловая на последнем этаже — примерно вдвое больше, новостройка — до 50 Вт/м²", () => {
    const corner = roomLoss({ ...flat, ...ROOM_TEMPLATES[1].room });
    expect(corner.need / roomLoss(flat).need).toBeGreaterThan(1.8);
    const fresh = roomLoss({ ...flat, ...ROOM_TEMPLATES[2].room });
    expect(fresh.need / 20).toBeLessThan(50);
  });

  it("отдача по EN 442: при ΔT 50 вместо 70 остаётся ~65 %", () => {
    expect(realWatts(180, 70, 90, 20)).toBeCloseTo(180);
    expect(realWatts(180, 70, 70, 20) / 180).toBeCloseTo(0.646, 2);
    expect(steelLength(1480, 500, 70, 20)).toBe(1000);
  });

  it("секции и панели из названия", () => {
    expect(parseSection("Радіатор біметал CALOR 500/76 (1секц. = 175 Вт; 1,255 кг)")).toEqual({ height: 500, w70: 175 });
    expect(parseSection("Біметалеві радіатори Koer 100 Bimetal-350 Extreme (KR3241) / Ціна за 1 секцію", { "Тепловіддача (∆Т=50°С), Вт": "78", "Тепловіддача (∆Т=70°С), Вт": "108" })).toEqual({ height: 350, w70: 108 });
    expect(parseSection("Комплект кріплень Koer SET-17 до стіни для алюмінієвих радіаторів 500 Вт")).toBeNull();
    expect(parseSteel("Сталевий радіатор KOER 22x500x900S (1737 Вт)")).toMatchObject({ type: "22", height: 500, length: 900 });
    expect(parseSteel("Радіатор сталевий Korado 22VK 300x800 з нижнім підключенням")).toMatchObject({ height: 300, length: 800, w50: 800 });
    expect(parseSteel("Сталевий радіатор IDMAR Eco Heat 22 тип 500x 1000 БП")).toMatchObject({ height: 500, length: 1000 });
  });
});
