import { describe, expect, it } from "vitest";

import { calculateFloor, heatFromSurface, isFloorPipe, MAX_LOOP, parseCable, parseManifold, parseMat, pickElectric, type FloorInput } from "~/lib/calc/floor";

const room: FloorInput = { width: 4, length: 5, furniture: 0, step: 15, cover: "tile", loss: 40, indoor: 21, bath: false, manifold: 0 };

describe("тепла підлога", () => {
  it("на 1 м² с шагом 10 / 15 / 20 см — 10,5 / 7 / 5,3 м трубы (как в FAQ)", () => {
    const perM2 = (step: 10 | 15 | 20) => calculateFloor({ ...room, width: 10, length: 10, step }).pipe / 100;
    expect(perM2(10)).toBeCloseTo(10.5, 1);
    expect(perM2(15)).toBeCloseTo(7, 1);
    expect(perM2(20)).toBeCloseTo(5.25, 1);
  });

  it("контур не длиннее 90 м вместе с подводкой", () => {
    for (const manifold of [0, 5, 15, 25]) {
      const r = calculateFloor({ ...room, width: 8, length: 10, manifold });
      expect(r.loopLength).toBeLessThanOrEqual(MAX_LOOP + 1);
      expect(r.loops).toBeGreaterThanOrEqual(6);
    }
  });

  it("утеплённому дому хватает пола при мягкой воде, старому — нет", () => {
    const r = calculateFloor(room);
    expect(r.enough).toBe(true);
    expect(r.supply).toBeGreaterThan(28);
    expect(r.supply).toBeLessThan(40);
    const old = calculateFloor({ ...room, loss: 100 });
    expect(old.enough).toBe(false);
    expect(old.surface).toBe(29);
    expect(heatFromSurface(29 - 21)).toBeGreaterThan(80);
  });

  it("всё под мебелью — нечего греть", () => {
    expect(calculateFloor({ ...room, furniture: 20 })).toMatchObject({ area: 0, pipe: 0, loops: 0 });
  });

  it("мат и кабель: самый большой, что помещается; на большую площадь — несколько", () => {
    const items = [1, 2, 3, 5, 12].map((size) => ({ size }));
    expect(pickElectric(items, 3.5)).toEqual({ item: { size: 3 }, quantity: 1 });
    expect(pickElectric(items, 24)).toEqual({ item: { size: 12 }, quantity: 2 });
    expect(pickElectric(items, 0.4)).toBeNull();
  });

  it("товары из названий", () => {
    expect(parseManifold('Колекторний блок з витратомірами Koer KR.1110-05 1"x5 ways (KR2642)')).toBe(5);
    expect(parseManifold('Колекторний блок із витратомірами ITAL HC1-03 x 3/4"Ek, нержавіюча сталь')).toBe(3);
    expect(parseManifold('Колектор у зборі з кріпленням 1" - 10 вих. НЕРЖ (витратомір + євроконус) WEZER')).toBe(10);
    expect(parseManifold("Витратомір для колектора")).toBeNull();
    expect(isFloorPipe("Труба для теплої підлоги PLM PE-RT EVOH 16x2.0 600 м")).toBe(true);
    expect(isFloorPipe("Труба для теплої підлоги WEZER PE-RT 16x2.0, бухта 600 м"), "без барьера").toBe(false);
    expect(isFloorPipe("Труба металопластикова Koer PERT/AL/PERT 16*2,0 (100 м)")).toBe(false);
    expect(isFloorPipe("Труба Koer PEX-A EVOH 20*2,8 з кисневим бар'єром")).toBe(false);
    expect(parseMat("Нагрівальний мат ZUBR DC Mat 160 / 1,5 кв.м")).toBe(1.5);
    expect(parseCable("Нагрівальний кабель ZUBR DC Cable 17 / 720 Вт 42 м")).toBe(720);
  });
});
