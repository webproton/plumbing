// Калькулятор «Резервне живлення»: на сколько хватит зарядной станции и какая нужна под отключения по графику.
// Чистые функции без React — их проверяют тесты (tests/backup-power.test.ts).

/** КПД выхода 230 В у станций и инверторов: ~85 % ёмкости батареи доходит до розетки (паспорта EcoFlow, Bluetti, Jackery) */
export const AC_EFFICIENCY = 0.85;
/** КПД заряда от сети: ~90 % взятого из розетки попадает в батарею */
export const CHARGE_EFFICIENCY = 0.9;
/** Запас ёмкости: батарея стареет и на холоде отдаёт меньше */
export const RESERVE = 1.2;
/** Доля «работает постоянно», с которой прибор считается включённым одновременно с остальными */
const CONSTANT_DUTY = 0.33;

export interface Device {
  id: string;
  /** ключ в библиотеке приборов (для названия) или "custom" */
  kind: string;
  /** своё название — у прибора «Інший прилад» */
  name?: string;
  watts: number;
  qty: number;
  /** доля времени, когда прибор реально потребляет: 1 — весь час, 0.33 — циклами, 0.05 — несколько минут в час */
  duty: number;
  /** во сколько раз пусковая мощность больше рабочей (компрессор, насос) */
  surge: number;
}

export interface Schedule {
  /** часов без света подряд */
  off: number;
  /** часов со светом между отключениями (0 — свет не возвращается) */
  on: number;
}

export interface Station {
  capacityWh: number;
  outputW: number;
  chargeW: number;
}

export interface Load {
  /** средняя мощность за час отключения, Вт */
  avgW: number;
  /** сколько работает одновременно: всё постоянное + самый мощный из «ненадолго», Вт */
  peakW: number;
  /** пиковая с учётом запуска одного двигателя, Вт */
  surgeW: number;
}

const active = (devices: Device[]) => devices.filter((d) => d.qty > 0 && d.watts > 0 && d.duty > 0);

export function loadOf(devices: Device[]): Load {
  const list = active(devices);
  const avgW = list.reduce((sum, d) => sum + d.watts * d.qty * d.duty, 0);
  const constant = list.filter((d) => d.duty >= CONSTANT_DUTY).reduce((sum, d) => sum + d.watts * d.qty, 0);
  const shortMax = Math.max(0, ...list.filter((d) => d.duty < CONSTANT_DUTY).map((d) => d.watts * d.qty));
  const peakW = constant + shortMax;
  const startExtra = Math.max(0, ...list.map((d) => (Math.max(1, d.surge) - 1) * d.watts));
  return { avgW: round(avgW), peakW: round(peakW), surgeW: round(peakW + startExtra) };
}

/** Часов работы станции на этой нагрузке (Infinity — нагрузки нет) */
export function runtimeHours(capacityWh: number, avgW: number): number {
  if (avgW <= 0) return Infinity;
  return (capacityWh * AC_EFFICIENCY) / avgW;
}

/** Энергия из батареи за одно отключение, Вт·год (с потерями инвертора) */
export function drawPerOutage(load: Load, schedule: Schedule): number {
  return (load.avgW * schedule.off) / AC_EFFICIENCY;
}

/** Классы мощности инверторов, Вт: рекомендуем ближайший не меньше нужного */
export const OUTPUT_CLASSES = [300, 600, 800, 1000, 1200, 1500, 1800, 2000, 2400, 3000, 3600, 4000, 5000, 6000, 8000, 10000];

export interface Recommendation {
  capacityWh: number;
  outputW: number;
  surgeW: number;
  /** мощность заряда от сети, чтобы успеть зарядиться, пока свет есть (0 — свет не возвращается) */
  chargeW: number;
}

export function recommend(load: Load, schedule: Schedule): Recommendation {
  const draw = drawPerOutage(load, schedule);
  const outputW = OUTPUT_CLASSES.find((c) => c >= load.peakW) ?? roundUp(load.peakW, 1000);
  return {
    capacityWh: draw > 0 ? Math.max(200, roundUp(draw * RESERVE, 100)) : 0,
    outputW: load.peakW > 0 ? outputW : 0,
    surgeW: roundUp(load.surgeW, 100),
    chargeW: schedule.on > 0 && draw > 0 ? roundUp(draw / (schedule.on * CHARGE_EFFICIENCY), 50) : 0,
  };
}

export interface Point {
  /** часов от начала первого отключения */
  t: number;
  /** заряд 0..1 */
  soc: number;
  grid: boolean;
}

export interface Simulation {
  points: Point[];
  /** через сколько часов станция впервые разрядится (null — хватает на все сутки) */
  emptyAt: number | null;
  /** самый низкий заряд за сутки, 0..1 */
  minSoc: number;
  /** успевает ли зарядиться обратно до 100 % перед каждым следующим отключением */
  recovers: boolean;
}

/** Заряд станции по часам на сутки: начинаем полной в момент отключения, дальше — по графику */
export function simulate(station: Station, load: Load, schedule: Schedule, hours = 24, step = 1 / 12): Simulation {
  const cap = Math.max(1, station.capacityWh);
  const cycle = schedule.on > 0 ? schedule.off + schedule.on : Infinity;
  const drain = load.avgW / AC_EFFICIENCY; // Вт из батареи
  const charge = station.chargeW * CHARGE_EFFICIENCY; // Вт в батарею
  let soc = 1;
  let emptyAt: number | null = null;
  let minSoc = 1;
  let recovers = true;
  const points: Point[] = [{ t: 0, soc, grid: false }];
  const steps = Math.round(hours / step);
  for (let i = 1; i <= steps; i++) {
    const t = i * step;
    const phase = (t - step / 2) % cycle; // середина шага: без/со светом
    const grid = phase >= schedule.off;
    const wasGrid = points[points.length - 1].grid;
    if (!grid && wasGrid && soc < 0.999) recovers = false; // новое отключение, а станция не дозарядилась
    soc = grid ? Math.min(1, soc + (charge * step) / cap) : Math.max(0, soc - (drain * step) / cap);
    if (soc === 0 && emptyAt === null) emptyAt = exactEmpty(points[points.length - 1], drain, cap, step);
    minSoc = Math.min(minSoc, soc);
    points.push({ t: round(t, 3), soc, grid });
  }
  return { points, emptyAt: emptyAt === null ? null : round(emptyAt, 2), minSoc, recovers };
}

/** Точный момент нуля внутри шага (иначе время «сядет через» прыгает по 5 минут) */
function exactEmpty(prev: Point, drain: number, cap: number, step: number): number {
  if (drain <= 0) return prev.t + step;
  return prev.t + Math.min(step, (prev.soc * cap) / drain);
}

/** «5 год 40 хв» / «5 ч 40 мин»; округление до 10 минут — точнее расчёт не бывает */
export function formatHours(h: number, units: { h: string; m: string }): string {
  if (!Number.isFinite(h)) return "∞";
  const minutes = Math.max(0, Math.round((h * 60) / 10) * 10);
  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  if (hh === 0) return `${mm} ${units.m}`;
  return mm ? `${hh} ${units.h} ${mm} ${units.m}` : `${hh} ${units.h}`;
}

function round(n: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function roundUp(n: number, to: number): number {
  return Math.ceil(n / to) * to;
}
