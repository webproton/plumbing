// Калькулятор «Тепла підлога»: водяная — труба, контуры, температура; электрическая — мат или кабель.
// Теплоотдача пола и коэффициенты — по EN 1264. Тесты — tests/floor.test.ts.
import { toNumber } from "./page";

export interface FloorInput {
  width: number;
  length: number;
  /** площа під меблями й технікою без ніжок, м² — там підлогу не гріють */
  furniture: number;
  /** крок труби, см */
  step: 10 | 15 | 20;
  cover: Cover;
  /** тепловтрати кімнати, Вт/м² */
  loss: number;
  indoor: number;
  bath: boolean;
  /** від кімнати до колектора, м */
  manifold: number;
}

export type Cover = "tile" | "laminate" | "parquet";

export interface FloorResult {
  area: number;
  /** труба в підлозі + підводка до колектора, м */
  pipe: number;
  loops: number;
  loopLength: number;
  /** скільки тепла підлога має дати з 1 м² обігріву, Вт */
  perM2: number;
  /** температура поверхні, °C, і межа для цієї кімнати */
  surface: number;
  limit: number;
  /** чи вистачить самої підлоги без радіаторів */
  enough: boolean;
  /** температура води на подачі, °C */
  supply: number;
  /** витрата на всі контури, л/хв */
  flow: number;
  staples: number;
  perimeter: number;
}

/** Контур труби 16 мм довший за 90 м насос уже погано прокачує */
export const MAX_LOOP = 90;
/** Різниця подачі й обратки, °C */
const DT = 7;
/** Вт/(м²·°C): скільки тепла проходить від води крізь стяжку 5 см і покриття */
const K: Record<Cover, Record<number, number>> = {
  tile: { 10: 6, 15: 5.2, 20: 4.5 },
  laminate: { 10: 4.2, 15: 3.8, 20: 3.4 },
  parquet: { 10: 3.4, 15: 3.1, 20: 2.8 },
};

/** Тепло з 1 м² підлоги за температурою поверхні (EN 1264): 8,92 · (tпідлоги − tкімнати)^1,1 */
export const heatFromSurface = (dt: number) => 8.92 * Math.max(0, dt) ** 1.1;

export function heatedArea(i: Pick<FloorInput, "width" | "length" | "furniture">): number {
  return Math.max(0, Math.round((i.width * i.length - i.furniture) * 10) / 10);
}

export function calculateFloor(i: FloorInput): FloorResult {
  const area = heatedArea(i);
  const limit = i.bath ? 33 : 29;
  const needed = area > 0 ? (i.loss * i.width * i.length) / area : 0;
  const perM2 = Math.min(needed, heatFromSurface(limit - i.indoor));
  const inFloor = (area / (i.step / 100)) * 1.05;
  const feed = i.manifold * 2;
  const loops = area > 0 ? Math.max(1, Math.ceil(inFloor / Math.max(20, MAX_LOOP - feed))) : 0;
  const pipe = Math.ceil(inFloor + feed * loops);
  return {
    area,
    pipe: area > 0 ? pipe : 0,
    loops,
    loopLength: loops ? Math.ceil(pipe / loops) : 0,
    perM2: Math.round(perM2),
    surface: Math.round((i.indoor + (perM2 / 8.92) ** (1 / 1.1)) * 10) / 10,
    limit,
    enough: needed <= heatFromSurface(limit - i.indoor) + 0.5,
    supply: Math.round(i.indoor + perM2 / K[i.cover][i.step] + DT / 2),
    flow: Math.round(((perM2 * area * 1.1 * 0.86) / DT / 60) * 10) / 10,
    staples: Math.ceil((inFloor * 2.5) / 10) * 10,
    perimeter: Math.ceil((i.width + i.length) * 2),
  };
}

/** Електрична: 150 Вт/м² — комфорт, основне опалення потребує більше й добре утепленої підлоги */
export const ELECTRIC_W = 150;

/** Скільки однакових матів чи кабелів і якого розміру: найбільший, що вміщується (мат не можна вкоротити) */
export function pickElectric<T extends { size: number }>(items: T[], need: number): { item: T; quantity: number } | null {
  const sorted = [...items].sort((a, b) => b.size - a.size);
  if (!sorted.length || need <= 0) return null;
  for (let quantity = 1; quantity <= 10; quantity++) {
    const part = need / quantity;
    if (part > sorted[0].size * 1.15) continue;
    const item = sorted.find((x) => x.size <= part * 1.02);
    return item ? { item, quantity } : null;
  }
  return null;
}

/** Скільки виходів у колекторі: «1"x5», «x5 WAYS», «HC1-03», «- 3 вих.», «KR.1110-02», «5 контурів» */
export function parseManifold(name: string): number | null {
  if (!/витратомір/i.test(name) || !/блок|комплект|у зборі|в зборі|raftec/i.test(name)) return null;
  const n =
    /(\d{1,2})\s*(?:вих|контур|ways)/i.exec(name)?.[1] ??
    /["”]\s*[xх×]\s*(\d{1,2})(?![\d/.,"”])/i.exec(name)?.[1] ??
    /-0?(\d{1,2})S?(?=[\s,]|$)/.exec(name)?.[1] ??
    /A0(\d{2})\b/.exec(name)?.[1];
  const ports = toNumber(n);
  return ports && ports >= 2 && ports <= 14 ? ports : null;
}

/** Труба 16×2 с кислородным барьером, продаётся метрами */
export function isFloorPipe(name: string): boolean {
  return /^(труба|ital)/i.test(name) && /16\s*[xх*×]\s*2[.,]?[02]?(?!\d)/i.test(name) && /pe-?rt|pe-?x/i.test(name) && /evoh|кисн/i.test(name) && !/al/i.test(name.replace(/ital/i, ""));
}

export const parseMat = (name: string): number | null =>
  /нагрівальний мат/i.test(name) ? toNumber(/(\d+(?:[.,]\d+)?)\s*(?:кв|м²|м2)/i.exec(name)?.[1]) : null;

export const parseCable = (name: string): number | null =>
  /нагрівальний кабель/i.test(name) ? toNumber(/(\d{3,4})\s*Вт/i.exec(name)?.[1]) : null;
