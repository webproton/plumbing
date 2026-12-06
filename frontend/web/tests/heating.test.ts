import { describe, expect, it } from "vitest";

import { calculate, heatLossKW, litresFromName, powerFromName, pumpHeadFromName, type House } from "~/lib/calc/heating";

const house: House = {
  area: 100,
  height: 2.7,
  q: 0.6,
  placement: 1,
  outdoor: -23,
  indoor: 20,
  fuel: "gas",
  hotWater: "none",
  dhwFlow: 10,
};

describe("опалення: розрахунок", () => {
  it("пример из FAQ: 100 м², цегла, Дніпро — ~7 кВт, котел 9 кВт, ~1 500 м³ газу", () => {
    const r = calculate(house);
    expect(r.heatKW).toBeCloseTo(7.0, 1); // 0,6 × 270 × 43 = 6 966 Вт
    expect(r.wPerM2).toBe(70);
    expect(r.boilerKW).toBe(9);
    expect(r.boilerBy).toBe("heat");
    expect(r.seasonGasM3).toBeGreaterThan(1450);
    expect(r.seasonGasM3).toBeLessThan(1600);
  });

  it("двоконтурний: потужність визначає гаряча вода (10 л/хв ≈ 24 кВт)", () => {
    const r = calculate({ ...house, hotWater: "combi" });
    expect(r.dhwKW).toBeCloseTo(24.4, 1);
    expect(r.boilerKW).toBe(28);
    expect(r.boilerBy).toBe("dhw");
  });

  it("квартира всередині будинку втрачає 60 %, утеплення зменшує втрати", () => {
    const flat = heatLossKW({ ...house, placement: 0.6 });
    expect(flat).toBeCloseTo(heatLossKW(house) * 0.6, 5);
    expect(calculate({ ...house, q: 0.4 }).seasonGasM3).toBeLessThan(calculate(house).seasonGasM3);
  });

  it("насос, бак; електрика — без газу; порожня площа — нулі", () => {
    const r = calculate({ ...house, fuel: "electric" });
    expect(r.pumpHead).toBe(4);
    expect(r.pumpFlow).toBeCloseTo(0.3, 2);
    expect(r.tankLitres).toBe(12); // 7 кВт × 13 л = 91 л → 10 % = 9 л → 12 л
    expect(r.seasonGasM3).toBe(0);
    expect(calculate({ ...house, area: 0 }).boilerKW).toBe(0);
  });
});

describe("опалення: дані з назв товарів", () => {
  it("кВт, літри, напір насоса", () => {
    expect(powerFromName("Котел газовий двоконтурний 24 кВт")).toBe(24);
    expect(powerFromName("Котел електричний KOER KWH.E0108 WHITE 8 кВт колір білий")).toBe(8);
    expect(litresFromName("Бак розширювальний Koer KVT-2 2л. 1/2\"")).toBe(2);
    expect(litresFromName("Бак розширювальний 18 л для опалення")).toBe(18);
    expect(litresFromName("Льон сантехнічний")).toBeNull();
    expect(pumpHeadFromName("Насос циркуляційний Koer KP.GRS-25/4-130")).toBe(4);
    expect(pumpHeadFromName("Насос циркуляційний Vodomet VM32/80-180")).toBe(8);
  });
});
