import { describe, expect, it } from "vitest";

import { formatHours, loadOf, recommend, runtimeHours, simulate, type Device } from "~/lib/calc/backupPower";
import { devicesFromTemplate, TEMPLATES } from "~/lib/calc/backupPower.content";

const dev = (watts: number, qty: number, duty: number, surge = 1): Device => ({
  id: `${watts}-${duty}`,
  kind: "custom",
  watts,
  qty,
  duty,
  surge,
});

describe("резервне живлення: нагрузка", () => {
  it("средняя — по доле времени, одновременно — постоянные + самый мощный «ненадолго», пик — пуск двигателя", () => {
    const load = loadOf([dev(15, 1, 1), dev(150, 1, 0.33, 5), dev(2000, 1, 0.05), dev(750, 1, 0.1, 3)]);
    expect(load.avgW).toBe(Math.round(15 + 49.5 + 100 + 75));
    expect(load.peakW).toBe(15 + 150 + 2000);
    expect(load.surgeW).toBe(15 + 150 + 2000 + 1500); // холодильник ×5 = +600, насос ×3 = +1500 → берём больший
  });

  it("пустой список и нулевые приборы не ломают расчёт", () => {
    expect(loadOf([])).toEqual({ avgW: 0, peakW: 0, surgeW: 0 });
    expect(loadOf([dev(100, 0, 1)])).toEqual({ avgW: 0, peakW: 0, surgeW: 0 });
    expect(runtimeHours(1000, 0)).toBe(Infinity);
  });

  it("пример из FAQ: 1 000 Вт·год — роутер и три лампы ~20 ч, с холодильником ~9 ч", () => {
    const base = [dev(15, 1, 1), dev(9, 3, 1)];
    expect(runtimeHours(1000, loadOf(base).avgW)).toBeCloseTo(20.2, 1);
    expect(runtimeHours(1000, loadOf([...base, dev(150, 1, 0.33, 5)]).avgW)).toBeCloseTo(9.2, 1);
  });
});

describe("резервне живлення: подбор", () => {
  it("шаблон «Квартира: світло і зв'язок», 4/4", () => {
    const tpl = TEMPLATES.find((t) => t.id === "flat-min")!;
    const load = loadOf(devicesFromTemplate(tpl));
    expect(load.avgW).toBe(112);
    expect(recommend(load, tpl.schedule)).toEqual({ capacityWh: 700, outputW: 300, surgeW: 200, chargeW: 150 });
  });

  it("свет не возвращается — мощность заряда не нужна; выход — ближайший класс", () => {
    const rec = recommend(loadOf([dev(1300, 1, 1)]), { off: 3, on: 0 });
    expect(rec.chargeW).toBe(0);
    expect(rec.outputW).toBe(1500);
    expect(rec.capacityWh).toBe(5600); // 1300×3÷0,85×1,2 = 5505 → 5 600
  });

  it("рекомендованная станция переживает сутки по графику и успевает зарядиться", () => {
    for (const tpl of TEMPLATES) {
      const load = loadOf(devicesFromTemplate(tpl));
      const rec = recommend(load, tpl.schedule);
      const sim = simulate({ capacityWh: rec.capacityWh, outputW: rec.outputW, chargeW: rec.chargeW }, load, tpl.schedule);
      expect(sim.emptyAt, tpl.id).toBeNull();
      expect(sim.recovers, tpl.id).toBe(true);
    }
  });
});

describe("резервне живлення: сутки", () => {
  const load = loadOf([dev(100, 1, 1)]); // 100 Вт → из батареи 117,6 Вт

  it("маленькая станция садится внутри первого отключения — точное время", () => {
    const sim = simulate({ capacityWh: 300, outputW: 300, chargeW: 300 }, load, { off: 4, on: 4 });
    expect(sim.emptyAt).toBeCloseTo(2.55, 2); // 300 × 0,85 ÷ 100
    expect(sim.points[0]).toEqual({ t: 0, soc: 1, grid: false });
    expect(sim.points.at(-1)!.t).toBe(24);
  });

  it("слабая зарядка — станция не успевает восстановиться между отключениями", () => {
    const sim = simulate({ capacityWh: 1000, outputW: 300, chargeW: 50 }, load, { off: 4, on: 4 });
    expect(sim.recovers).toBe(false);
    expect(sim.minSoc).toBeLessThan(0.53); // после первого отключения заряд ~53 %, дальше только ниже
  });

  it("часы и минуты по-людски, с округлением до 10 минут", () => {
    const units = { h: "год", m: "хв" };
    expect(formatHours(5.67, units)).toBe("5 год 40 хв");
    expect(formatHours(4, units)).toBe("4 год");
    expect(formatHours(0.3, units)).toBe("20 хв");
    expect(formatHours(Infinity, units)).toBe("∞");
  });
});
