import { describe, expect, it } from "vitest";

import { calculatePump, frictionLoss, headAt, parsePump, pumpFits, usableShare, type PumpInput } from "~/lib/calc/pump";

const well: PumpInput = { source: "well", depth: 20, distance: 10, height: 4, bar: 2.5, inlet: 1, flow: 23 };

describe("насос: розрахунок", () => {
  it("пример из FAQ: вода на 20 м, кран на 4 м, 2,5 бар — около 50 м", () => {
    const r = calculatePump(well);
    expect(r.lift).toBe(24);
    expect(r.pressure).toBe(25);
    expect(r.head).toBeGreaterThanOrEqual(50);
    expect(r.head).toBeLessThanOrEqual(53);
    expect(r.surface).toBe(false);
    expect([r.relayOn, r.relayOff]).toEqual([1.5, 3]);
    expect(r.tankLitres).toBe(80);
  });

  it("с колодца 6 м станция достаёт, с 10 м — уже нет; дальняя труба тоже мешает", () => {
    expect(calculatePump({ ...well, source: "dug", depth: 6 }).surface).toBe(true);
    expect(calculatePump({ ...well, source: "dug", depth: 10 }).surface).toBe(false);
    expect(calculatePump({ ...well, source: "dug", depth: 6, distance: 40 }).surface).toBe(false);
  });

  it("повышение давления: считаем только разницу, хватает — насос не нужен", () => {
    const r = calculatePump({ ...well, source: "boost", inlet: 1, bar: 2 });
    expect(r.head).toBe(12);
    expect(r.tankLitres).toBe(0);
    expect(calculatePump({ ...well, source: "boost", inlet: 2.5, bar: 2 }).head).toBe(0);
  });

  it("потери в трубе 32 мм: 2 м³/ч на 100 м — несколько метров; из бака 100 л выходит около трети", () => {
    expect(frictionLoss(33.3, 100, 32)).toBeGreaterThan(4);
    expect(frictionLoss(33.3, 100, 32)).toBeLessThan(8);
    expect(usableShare(1.5, 3)).toBeGreaterThan(0.33);
    expect(usableShare(1.5, 3)).toBeLessThan(0.38);
  });
});

describe("насос: характеристики из названия", () => {
  it.each([
    ["Насос свердловинний KOER 4TMS5.1-38/5 (нижній забір води) Н=38М, Q=6кбМ, P=370 Вт, каб.12м", 38, 100, 0.37],
    ["Насос свердловинний SHIMGE 4SP(m) 3/7-0.37 кВт, Н49(35)м, Q80(50) л/хв, Ø96 мм", 49, 80, 0.37],
    ["3SEm 221-0.75 FORWATER 3\" JIADI насос свердл. відц. 40м каб (H=86m, Q=3.8m3)", 86, 63, null],
    ["JET 100S GRANDWATER (нерж.) + SS 24L(нерж) станція (1,1кВт, Нmax=50м, Qmax=52л/хв)", 50, 52, 1.1],
    ["Свердловинний насос TATRA-line 0.37кВт, Q.max 47л/мин., H.max 55м. 3SDM-2.8/15", 55, 47, 0.37],
  ])("%s", (name, maxHead, maxFlow, kW) => {
    expect(parsePump(name)).toMatchObject({ maxHead, maxFlow, kW });
  });

  it("характеристики поставщика важнее названия; запчасти — не насосы", () => {
    const p = parsePump("Центробіжний глибинний насос Grandfar 4SRm2 / 27", { "Максимальний напір (м)": "175", "Продуктивність (л/хв)": "60,00", "Потужність (Вт)": "1500" });
    expect(p).toMatchObject({ maxHead: 175, maxFlow: 60, kW: 1.5 });
    expect(parsePump("П'ятерник для насосної станції 80мм")).toBeNull();
  });

  it("насос подходит по точке на кривой, а не по максимумам; слишком сильный не берём", () => {
    const r = calculatePump(well);
    const spec = { maxHead: 65, maxFlow: 80, kW: null, curve: 2 };
    expect(headAt(spec, 0)).toBe(65);
    expect(headAt(spec, 80)).toBe(0);
    expect(pumpFits(spec, r, well.flow)).toBe(true);
    expect(pumpFits({ ...spec, maxFlow: 30 }, r, well.flow)).toBe(false);
    expect(pumpFits({ ...spec, maxHead: 206 }, r, well.flow)).toBe(false);
  });
});
