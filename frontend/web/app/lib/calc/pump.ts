// Калькулятор «Насос»: нужный напор и расход → насос и гидроаккумулятор. Тесты — tests/pump.test.ts.
import { toNumber } from "./page";

/** свердловина / колодязь / слабкий тиск у мережі */
export type Source = "well" | "dug" | "boost";

export interface PumpInput {
  source: Source;
  /** глибина до води, коли насос працює (динамічний рівень), м */
  depth: number;
  /** від джерела до будинку, м */
  distance: number;
  /** висота найвищого крана над землею, м */
  height: number;
  /** бажаний тиск у крані, бар */
  bar: number;
  /** тиск, що вже є в мережі (лише для підвищення), бар */
  inlet: number;
  /** витрата, коли відкрито все вибране, л/хв */
  flow: number;
}

export interface PumpResult {
  /** підйом води, м */
  lift: number;
  /** втрати в трубі, м */
  friction: number;
  /** тиск у крані, м */
  pressure: number;
  /** потрібний напір на робочій витраті, м */
  head: number;
  /** напір, без якого реле не вимкне насос, м */
  shutoff: number;
  /** зовнішній діаметр труби, мм */
  pipe: number;
  /** чи дістане воду насос, що стоїть нагорі */
  surface: boolean;
  /** реле: увімкнення й вимкнення, бар */
  relayOn: number;
  relayOff: number;
  tankLitres: number;
  /** скільки води віддасть повний бак без світла, л */
  reserve: number;
}

/** Поверхневий насос піднімає воду не глибше 8 м; кожні 10 м горизонтальної труби — ще мінус метр */
export const SUCTION_LIMIT = 8;
export const TANKS = [24, 50, 80, 100, 150, 200, 300];
/** Внутрішній діаметр поліетиленової труби PN10, мм */
const INNER: Record<number, number> = { 25: 20.4, 32: 26, 40: 32.6, 50: 40.8 };

/** Втрати на тертя в поліетиленовій трубі (Хазен — Вільямс, C = 140) + 20 % на повороти й клапан, м */
export function frictionLoss(flowLpm: number, length: number, pipe: number): number {
  const q = flowLpm / 60000;
  const d = INNER[pipe] / 1000;
  return ((10.67 * length * q ** 1.852) / (140 ** 1.852 * d ** 4.87)) * 1.2;
}

/** Частка бака, яку насос справді наповнює водою між увімкненням і вимкненням */
export function usableShare(on: number, off: number): number {
  return ((off - on) / (off + 1)) * ((on * 0.9 + 1) / (on + 1));
}

export function calculatePump(i: PumpInput): PumpResult {
  const boost = i.source === "boost";
  const surface = !boost && i.depth + i.distance / 10 <= SUCTION_LIMIT;
  const pipe = i.flow <= 18 ? 25 : i.flow <= 45 ? 32 : i.flow <= 80 ? 40 : 50;
  const lift = boost ? 0 : i.depth + i.height;
  const friction = boost ? 2 : frictionLoss(i.flow, i.depth + i.distance + i.height, pipe);
  const pressure = Math.max(0, (boost ? i.bar - i.inlet : i.bar) * 10);
  const relayOn = Math.max(1, i.bar - 1);
  const relayOff = relayOn + 1.5;
  // найгірший режим — витрата вдвічі менша за подачу насоса; пусків на годину: станція 30, свердловинний 15
  const usable = (i.flow * 60) / (4 * (surface ? 30 : 15));
  const share = usableShare(relayOn, relayOff);
  const tankLitres = boost || i.flow <= 0 ? 0 : (TANKS.find((t) => t * share >= usable) ?? TANKS[TANKS.length - 1]);
  return {
    lift: Math.round(lift),
    friction: Math.round(friction * 10) / 10,
    pressure: Math.round(pressure),
    head: pressure > 0 ? Math.ceil(lift + friction + pressure) : 0,
    shutoff: boost ? 0 : Math.ceil(lift + relayOff * 10 + 2),
    pipe,
    surface,
    relayOn,
    relayOff,
    tankLitres,
    reserve: Math.round(tankLitres * share),
  };
}

export interface PumpSpec {
  /** максимальний напір (без витрати), м */
  maxHead: number;
  /** максимальна витрата (без напору), л/хв */
  maxFlow: number;
  kW: number | null;
  /** форма кривої: 1 — пряма (вихрові, шнекові), 2 — парабола (відцентрові) */
  curve: number;
}

/** Напір насоса на потрібній витраті: у паспорті й назві є лише краї кривої */
export function headAt(p: PumpSpec, flow: number): number {
  return flow >= p.maxFlow ? 0 : p.maxHead * (1 - (flow / p.maxFlow) ** p.curve);
}

/** Підходить і не занадто сильний: утричі потужніший насос частіше вмикається й даремно їсть струм */
export function pumpFits(p: PumpSpec, r: PumpResult, flow: number): boolean {
  return headAt(p, flow) >= r.head && p.maxHead >= r.shutoff && p.maxHead <= r.head * 2 + 20;
}

type Attrs = Record<string, string | number | boolean | null> | null | undefined;

/** «Н=38М, Q=6кбМ, P=370 Вт», «Н49(35)м, Q80(50) л/хв», «Hmax 36 м, Qmax 40 л/хв» або характеристики постачальника */
export function parsePump(name: string, attrs?: Attrs): PumpSpec | null {
  const head = /(?:^|[\s,(])[hн]\s*\.?(?:max)?\.?\s*=?\s*(\d+(?:[.,]\d+)?)(?:\(\d+\))?\s*[мm]/i.exec(name)?.[1];
  const flow =
    /(?:^|[\s,(])q\s*\.?(?:max)?\.?\s*=?\s*(\d+(?:[.,]\d+)?)(?:\([\d.,]+\))?\s*(л|кб|[мm])/i.exec(name) ?? undefined;
  const maxHead = toNumber(attrs?.["Максимальний напір (м)"]) ?? toNumber(head);
  const named = flow && toNumber(flow[1])! * (/л/i.test(flow[2]) ? 1 : 1000 / 60);
  const maxFlow = toNumber(attrs?.["Продуктивність (л/хв)"]) ?? named;
  if (!maxHead || !maxFlow) return null;
  const watts = toNumber(attrs?.["Потужність (Вт)"]) ?? toNumber(/(\d+)\s*Вт/i.exec(name)?.[1]);
  const kW = toNumber(/(\d+(?:[.,]\d+)?)\s*кВт/i.exec(name)?.[1]) ?? (watts ? watts / 1000 : null);
  const curve = /шнек|qgd|gwda|вихр|skm|\bqb|\bpw/i.test(name) ? 1 : /станц|jet/i.test(name) ? 1.5 : 2;
  return { maxHead, maxFlow: Math.round(maxFlow), kW, curve };
}
