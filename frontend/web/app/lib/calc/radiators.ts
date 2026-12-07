// Калькулятор «Радіатори»: теплопотери комнаты по стенам, окнам и воздуху → секции или панельный радиатор.
// Упрощённая методика ДСТУ EN 12831. Тесты — tests/radiators.test.ts.
import { toNumber } from "./page";

export interface Room {
  area: number;
  height: number;
  /** зовнішні стіни: 1 — звичайна кімната, 2 — кутова */
  walls: 1 | 2;
  windows: number;
  /** ширина одного вікна, м (висота — 1,4 м) */
  windowWidth: number;
  /** коефіцієнти теплопередачі стіни й вікна, Вт/(м²·°C) */
  wallU: number;
  windowU: number;
  /** над кімнатою холодне горище / під кімнатою холодний підвал */
  coldTop: boolean;
  coldFloor: boolean;
  outdoor: number;
  indoor: number;
  /** середня температура води в радіаторі, °C */
  water: number;
}

export const WINDOW_HEIGHT = 1.4;
/** Запас 15 %: кути, відкоси, прогрів після провітрювання */
export const RESERVE = 1.15;
/** Показник радіатора: віддача змінюється як (ΔT)^1,3 (EN 442) */
const EXPONENT = 1.3;
/** Більше секцій в одному радіаторі гріють погано: вода не доходить до кінця */
export const MAX_SECTIONS = 12;

export interface RoomLoss {
  walls: number;
  windows: number;
  air: number;
  top: number;
  floor: number;
  total: number;
  /** з запасом — стільки мають давати радіатори, Вт */
  need: number;
}

export function roomLoss(r: Room): RoomLoss {
  const dt = Math.max(0, r.indoor - r.outdoor);
  // кімната зі сторонами 1 : 1,3; вікно дивиться на коротку стіну
  const short = Math.sqrt(r.area / 1.3);
  const outer = (short + (r.walls === 2 ? short * 1.3 : 0)) * r.height;
  const glass = Math.min(outer * 0.8, r.windows * r.windowWidth * WINDOW_HEIGHT);
  const walls = (outer - glass) * r.wallU * dt;
  const windows = glass * r.windowU * dt;
  // старі вікна продувають: повітря міняється щогодини, а не раз на дві
  const air = 0.34 * (r.windowU > 2.5 ? 1 : 0.5) * r.area * r.height * dt;
  const top = r.coldTop ? r.area * r.wallU * 0.7 * dt * 0.9 : 0;
  const floor = r.coldFloor ? r.area * r.wallU * 0.7 * dt * 0.5 : 0;
  const total = walls + windows + air + top + floor;
  const round = Math.round;
  return {
    walls: round(walls),
    windows: round(windows),
    air: round(air),
    top: round(top),
    floor: round(floor),
    total: round(total),
    need: round(total * RESERVE),
  };
}

/** Реальна віддача, якщо вода не така гаряча, як у паспорті */
export function realWatts(rated: number, ratedDt: number, water: number, indoor: number): number {
  return rated * (Math.max(1, water - indoor) / ratedDt) ** EXPONENT;
}

/** Типова секція, Вт при ΔT 70 °C — коли в каталозі потрібної немає */
export const TYPICAL_SECTION: Record<number, number> = { 500: 170, 350: 120 };
/** Панельний радіатор 22 типу, Вт на метр довжини при ΔT 50 °C */
const STEEL_W50: Record<string, Record<number, number>> = {
  "11": { 300: 590, 500: 900, 600: 1040 },
  "22": { 300: 1000, 500: 1480, 600: 1700 },
  "33": { 300: 1430, 500: 2090, 600: 2390 },
};

export interface SectionSpec {
  height: number;
  /** Вт однієї секції при ΔT 70 °C */
  w70: number;
}

export interface SteelSpec {
  type: string;
  height: number;
  length: number;
  w50: number;
}

type Attrs = Record<string, string | number | boolean | null> | null | undefined;

export function parseSection(name: string, attrs?: Attrs): SectionSpec | null {
  if (!/біметал|алюм/i.test(name) || /комплект|кріпл|прокладк|пробк|трубчаст/i.test(name)) return null;
  const height = toNumber(/(?:^|\D)(200|300|350|500)(?!\d)/.exec(name)?.[1]);
  const key = Object.keys(attrs ?? {}).find((k) => /70/.test(k) && /тепловіддача/i.test(k));
  const w70 = toNumber(key && attrs?.[key]) ?? toNumber(/секц\D*(\d+)\s*Вт/i.exec(name)?.[1]);
  return height && w70 ? { height, w70 } : null;
}

/** «Korado 22VK 300x800», «KOER 22x500x900S», «HIDROS 22 тип 500х1400K» — тип, высота и длина */
export function parseSteel(name: string): SteelSpec | null {
  if (!/радіатор/i.test(name)) return null;
  const m = /(?:^|\D)(11|22|33)\s*(?:тип|v?k)?\D{0,12}?(300|500|600)\s*[xх×*]\s*(\d{3,4})/i.exec(name);
  const perMetre = m && STEEL_W50[m[1]]?.[Number(m[2])];
  if (!m || !perMetre) return null;
  return { type: m[1], height: Number(m[2]), length: Number(m[3]), w50: Math.round((perMetre * Number(m[3])) / 1000) };
}

/** Длина панельного радиатора 22 типа под нужную мощность, мм (шаг 100) */
export function steelLength(watts: number, height: number, water: number, indoor: number): number {
  return Math.max(400, Math.ceil(watts / realWatts(STEEL_W50["22"][height], 50, water, indoor) / 0.1) * 100);
}
