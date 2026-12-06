// Калькулятор «Опалення»: теплопотери дома → мощность котла, насос, расширительный бак, расход за сезон.
// Метод — по удельной тепловой характеристике здания (Вт/м³·°C), как в справочниках по отоплению; это оценка,
// а не проект: под расчётом на странице так и написано. Тесты — tests/heating.test.ts.

export type Fuel = "gas" | "electric" | "solid";
export type HotWater = "none" | "combi" | "indirect";

export interface House {
  /** опалювана площа, м² */
  area: number;
  /** висота стелі, м */
  height: number;
  /** питома теплова характеристика, Вт/(м³·°C) — залежить від утеплення */
  q: number;
  /** квартира з сусідами втрачає менше тепла, ніж окремий будинок */
  placement: number;
  /** розрахункова температура на вулиці (найхолодніша п'ятиденка), °C */
  outdoor: number;
  /** температура в будинку, °C */
  indoor: number;
  fuel: Fuel;
  hotWater: HotWater;
  /** гаряча вода від двоконтурного котла, л/хв (один душ — близько 10) */
  dhwFlow: number;
}

/** Запас потужності котла: 20 % — на сильніший мороз і прогрів після провітрювання */
export const BOILER_RESERVE = 1.2;
/** Нагрів води з 10 до 45 °C: кВт на 1 л/хв (4,19 кДж/кг·°C × 35 °C ÷ 60 с) */
export const DHW_KW_PER_LPM = (4.19 * 35) / 60;
/** Опалювальний сезон: орієнтовно 170 діб із середньою температурою близько 0 °C */
export const SEASON_DAYS = 170;
export const SEASON_AVG_OUTDOOR = 0;
/** Теплота згоряння природного газу ≈ 9,3 кВт·год/м³, ККД звичайного котла ≈ 92 % */
export const GAS_KWH_PER_M3 = 9.3;
export const GAS_EFFICIENCY = 0.92;
/** Вода в системі з радіаторами — близько 13 л на 1 кВт; бак — близько 10 % цього обсягу */
export const LITRES_PER_KW = 13;
/** Різниця температур подачі й обратки, °C — для витрати насоса */
const SYSTEM_DT = 20;

export const BOILER_CLASSES = [6, 8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 32, 35, 40, 45, 50, 60, 70, 80, 100];
export const TANK_CLASSES = [6, 8, 12, 18, 24, 35, 50, 80, 100, 150, 200];

export interface HeatingResult {
  /** тепловтрати при розрахунковому морозі, кВт */
  heatKW: number;
  /** Вт на 1 м² — для порівняння з «правилом 100 Вт на метр» */
  wPerM2: number;
  /** потужність на гарячу воду (лише двоконтурний), кВт */
  dhwKW: number;
  /** рекомендована потужність котла (стандартний ряд), кВт */
  boilerKW: number;
  /** що визначило котел: опалення чи гаряча вода */
  boilerBy: "heat" | "dhw";
  /** витрата насоса, м³/год */
  pumpFlow: number;
  /** напір насоса, м (за площею: довші контури — більший опір) */
  pumpHead: number;
  /** обсяг води в системі, л */
  systemLitres: number;
  /** розширювальний бак, л */
  tankLitres: number;
  /** тепло за сезон, кВт·год */
  seasonKWh: number;
  /** газ за сезон, м³ (лише для газу) */
  seasonGasM3: number;
}

export function heatLossKW(h: House, outdoor = h.outdoor): number {
  const volume = Math.max(0, h.area) * Math.max(0, h.height);
  const dt = Math.max(0, h.indoor - outdoor);
  return (h.q * volume * dt * h.placement) / 1000;
}

export function calculate(h: House): HeatingResult {
  const heatKW = heatLossKW(h);
  const dhwKW = h.hotWater === "combi" ? Math.max(0, h.dhwFlow) * DHW_KW_PER_LPM : 0;
  const needed = Math.max(heatKW * BOILER_RESERVE, dhwKW);
  const boilerKW = heatKW > 0 || dhwKW > 0 ? (BOILER_CLASSES.find((c) => c >= needed) ?? Math.ceil(needed / 10) * 10) : 0;
  const systemLitres = heatKW * LITRES_PER_KW;
  const avgKW = heatLossKW(h, SEASON_AVG_OUTDOOR);
  const seasonKWh = avgKW * 24 * SEASON_DAYS;
  return {
    heatKW: round(heatKW, 1),
    wPerM2: h.area > 0 ? Math.round((heatKW * 1000) / h.area) : 0,
    dhwKW: round(dhwKW, 1),
    boilerKW,
    boilerBy: dhwKW > heatKW * BOILER_RESERVE ? "dhw" : "heat",
    pumpFlow: round((heatKW * 0.86) / SYSTEM_DT, 2),
    pumpHead: h.area <= 150 ? 4 : h.area <= 300 ? 6 : 8,
    systemLitres: Math.round(systemLitres),
    tankLitres: heatKW > 0 ? (TANK_CLASSES.find((c) => c >= systemLitres * 0.1) ?? 200) : 0,
    seasonKWh: Math.round(seasonKWh),
    seasonGasM3: h.fuel === "gas" ? Math.round(seasonKWh / (GAS_KWH_PER_M3 * GAS_EFFICIENCY)) : 0,
  };
}

/** Потужність, бак, напір насоса з назви товару: «Котел … 24 кВт», «Бак … 8 л», «Насос 25/6-180», «VM32/80» (дм) */
export function powerFromName(name: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*к[вw]т/i.exec(name);
  return m ? Number(m[1].replace(",", ".")) : null;
}

export function litresFromName(name: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*л(?![а-яіїє])/i.exec(name);
  return m ? Number(m[1].replace(",", ".")) : null;
}

export function pumpHeadFromName(name: string): number | null {
  const m = /\b(?:\D{0,3})(\d{2})\/(\d{1,3})\b/.exec(name);
  if (!m) return null;
  const head = Number(m[2]);
  return head >= 20 ? head / 10 : head;
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
