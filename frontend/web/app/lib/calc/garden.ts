// Калькулятор «Полив городу»: культури й площі → лінії поливу (трубка, стрічка, щілинна, сліпа + крапельниці),
// крани, заглушки, магістраль, дощувачі, вода на день. Тести — tests/garden.test.ts. Культури й шаблони — garden.content.ts.

/** водопровід / бочка на підставці (самоплив) / насос зі свердловини чи колодязя */
export type Source = "mains" | "barrel" | "pump";

/** Чим поливаємо грядки: трубка з емітерами (багаторічна), стрічка з емітерами, щілинна стрічка,
 *  сліпа трубка, у яку самі вставляєте крапельниці біля кожної рослини */
export type LineKind = "tube" | "tape" | "slot" | "pe";

export interface LineSpec {
  /** подача одного емітера (щілини, крапельниці), л/год */
  lph: number;
  /** кроки, з якими лінія продається (емітери вже всередині); у сліпої трубки крок будь-який — порожньо */
  steps: number[];
  /** найдовша лінія, з якої вода ще рівно виходить, м */
  run: number;
  /** стрічки під'єднують своїми стартерами, трубки — своїми */
  tape: boolean;
}

export const LINES: Record<LineKind, LineSpec> = {
  tube: { lph: 2, steps: [15, 20, 25, 30, 33, 40, 50], run: 100, tape: false },
  tape: { lph: 1.4, steps: [10, 15, 20, 30, 40], run: 80, tape: true },
  slot: { lph: 1, steps: [10, 20, 30], run: 50, tape: true },
  pe: { lph: 5, steps: [], run: 50, tape: false },
};
/** у сліпу трубку крапельниці ставлять як завгодно: від 10 см до 1,5 м */
export const FREE_STEP = { min: 10, max: 150 };

export interface Crop {
  /** «m2» — площа грядок; «pcs» — дерева, рахуємо штуками */
  unit: "m2" | "pcs";
  /** спосіб: лінія вздовж ряду / крапельниці під дерево / дощувач (газон) */
  method: "drip" | "tree" | "sprinkler";
  /** відстань між лініями (рядами), м */
  row: number;
  /** що радимо: тип лінії й крок емітерів, см */
  best: LineKind;
  step: number;
  /** відстань між рослинами в ряду, см — крок крапельниць у сліпій трубці */
  plant: number;
  /** вода в спеку: л на м² за добу (дерево — л на дерево) */
  litres: number;
}

export interface LinePick {
  kind: LineKind;
  step: number;
}

export interface GardenInput {
  source: Source;
  /** від крана чи бочки до городу, м */
  distance: number;
  /** довжина грядки (ряду), м */
  bedLength: number;
  /** площа (м²) або кількість (шт.) кожної культури */
  areas: Record<string, number>;
  /** «auto» — для кожної культури що радимо; інакше один тип на весь город */
  line: LineKind | "auto";
  /** вибране вручну для окремих культур */
  picks?: Record<string, LinePick>;
}

export interface Bed extends LinePick {
  id: string;
  rows: number;
  metres: number;
  emitters: number;
  /** ряд довший, ніж цей тип лінії поливає рівно */
  tooLong: boolean;
}

export interface GardenResult {
  beds: Bed[];
  /** метри ліній за типом і кроком: ключ «tube:30», «pe:40» */
  tube: Record<string, number>;
  tubeTotal: number;
  /** ліній = стартових кранів = заглушок; окремо стрічкові */
  lines: number;
  tapeLines: number;
  /** емітери в трубці / стрічці */
  emitters: number;
  /** крапельниці, які вставляєте самі (у сліпу трубку) */
  drippers: number;
  /** компенсовані крапельниці під дерева */
  treeDrippers: number;
  sprinklers: number;
  /** імпульсний дощувач (далеко б'є) чи обертовий (маленький газон) */
  impulse: boolean;
  /** вода на добу в спеку, л: крапельний + дощувач */
  dripLitres: number;
  lawnLitres: number;
  /** подача всіх емітерів і крапельниць разом, л/год */
  flow: number;
  /** на скільки черг (зон) ділити полив, щоб вистачило води з джерела */
  zones: number;
  /** скільки хвилин поливати кожну зону */
  minutes: number;
  /** бочка, щоб вистачило на день, л */
  barrel: number;
  /** магістраль уздовж торців грядок + до дерев, м */
  header: number;
  /** діаметр магістралі, мм: тонка не протягне багато ліній */
  headerMm: number;
  /** шланг від крана до городу, м (бухта найближча більша) */
  hose: number;
}

/** Скільки води дає джерело, л/год: кран ½" на дачі, бочка на підставці 1 м, побутова насосна станція */
export const CAPACITY: Record<Source, number> = { mains: 1200, barrel: 300, pump: 2000 };
/** Під дерево — дві компенсовані крапельниці по 8 л/год */
export const TREE_LPH = 8;
export const TREE_DRIPPERS = 2;
/** Обертовий дощувач поливає ~40 м², імпульсний — ~150 м² (з перекриттям кіл); подача ~ 600 і 1000 л/год */
const ROTARY = { area: 40, lph: 600 };
const IMPULSE = { area: 150, lph: 1000 };
export const BARRELS = [100, 200, 300, 500, 1000, 2000];
export const HOSES = [20, 30, 50];
/** запас лінії на підключення й повороти */
const SPARE = 1.05;

/** Найближчий крок із тих, з якими лінія продається; у сліпої трубки — будь-який у межах */
export function nearestStep(kind: LineKind, want: number): number {
  const steps = LINES[kind].steps;
  if (!steps.length) return Math.min(FREE_STEP.max, Math.max(FREE_STEP.min, Math.round(want)));
  return steps.reduce((best, s) => (Math.abs(s - want) < Math.abs(best - want) ? s : best));
}

/** Крок за замовчуванням для типу лінії: радимо свій; у сліпу трубку — крапельниця біля кожної рослини */
export function defaultStep(c: Crop, kind: LineKind): number {
  if (kind === c.best) return c.step;
  return nearestStep(kind, kind === "pe" ? c.plant : c.step);
}

/** Що стоїть у культури: вибране вручну, тип на весь город або що радимо */
export function pickFor(i: GardenInput, id: string, c: Crop): LinePick {
  const own = i.picks?.[id];
  if (own) return own;
  if (i.line === "auto") return { kind: c.best, step: c.step };
  return { kind: i.line, step: defaultStep(c, i.line) };
}

export const lineKey = (p: LinePick) => `${p.kind}:${p.step}`;

export function calculateGarden(i: GardenInput, crops: Record<string, Crop>): GardenResult {
  const beds: Bed[] = [];
  const tube: Record<string, number> = {};
  let width = 0;
  let trees = 0;
  let lawn = 0;
  let dripLitres = 0;
  let lawnLitres = 0;
  let flow = 0;
  const bed = Math.max(1, i.bedLength);
  for (const [id, amount] of Object.entries(i.areas)) {
    const c = crops[id];
    if (!c || amount <= 0) continue;
    if (c.method === "tree") {
      trees += amount;
      dripLitres += amount * c.litres;
    } else if (c.method === "sprinkler") {
      lawn += amount;
      lawnLitres += amount * c.litres;
    } else {
      const pick = pickFor(i, id, c);
      const line = LINES[pick.kind];
      // одна лінія на ряд: усього лінії = площа ÷ міжряддя, ряди не довші за грядку
      const length = amount / c.row;
      const rows = Math.max(1, Math.ceil(amount / bed / c.row - 1e-9));
      const metres = Math.ceil(length * SPARE - 1e-9);
      const emitters = Math.round(length / (pick.step / 100));
      tube[lineKey(pick)] = (tube[lineKey(pick)] ?? 0) + metres;
      beds.push({ id, ...pick, rows, metres, emitters, tooLong: Math.min(bed, length) > line.run });
      width += rows * c.row;
      flow += emitters * line.lph;
      dripLitres += amount * c.litres;
    }
  }
  const sum = (f: (b: Bed) => number) => beds.reduce((s, b) => s + f(b), 0);
  const treeDrippers = trees * TREE_DRIPPERS;
  flow += treeDrippers * TREE_LPH;
  const zones = flow > 0 ? Math.max(1, Math.ceil(flow / CAPACITY[i.source])) : 0;
  // зони однакові за подачею: кожна поливається стільки ж, скільки весь город за один раз
  const minutes = flow > 0 ? Math.round(((dripLitres / flow) * 60) / 5) * 5 : 0;
  const impulse = lawn > 60;
  const sprinklers = lawn > 0 ? Math.ceil(lawn / (impulse ? IMPULSE.area : ROTARY.area)) : 0;
  const total = dripLitres + lawnLitres;
  const hoseNeed = i.source === "barrel" ? 0 : i.distance;
  // магістраль несе воду однієї черги: до ~600 л/год вистачить 16 мм, далі 25 і 32 мм
  const zoneFlow = zones ? flow / zones : 0;
  return {
    beds,
    tube,
    tubeTotal: sum((b) => b.metres),
    lines: sum((b) => b.rows),
    tapeLines: sum((b) => (LINES[b.kind].tape ? b.rows : 0)),
    emitters: sum((b) => (b.kind === "pe" ? 0 : b.emitters)),
    drippers: sum((b) => (b.kind === "pe" ? b.emitters : 0)),
    treeDrippers,
    sprinklers,
    impulse,
    dripLitres: Math.round(dripLitres),
    lawnLitres: Math.round(lawnLitres),
    flow: Math.round(flow),
    zones,
    minutes: Math.max(flow > 0 ? 15 : 0, minutes),
    barrel: total > 0 ? (BARRELS.find((b) => b >= total) ?? Math.ceil(total / 1000) * 1000) : 0,
    // магістраль іде вздовж торців грядок; дерева — окрема лінія до них (~ 3 м на дерево)
    header: Math.ceil(width + trees * 3),
    headerMm: zoneFlow <= 600 ? 16 : zoneFlow <= 1500 ? 25 : 32,
    hose: total > 0 && (hoseNeed > 0 || lawn > 0) ? (HOSES.find((h) => h >= Math.max(hoseNeed, lawn > 0 ? 15 : 0)) ?? HOSES[HOSES.length - 1]) : 0,
  };
}

/** Час поливу газону: скільки хвилин має працювати кожен дощувач */
export function lawnMinutes(r: GardenResult): number {
  if (!r.sprinklers) return 0;
  const lph = (r.impulse ? IMPULSE.lph : ROTARY.lph) * r.sprinklers;
  return Math.max(10, Math.round(((r.lawnLitres / lph) * 60) / 5) * 5);
}

const FITTING = /стартер|стертер|кран|заглушк|муфт|кілоч|коліно|трійник|підставк|фум|тефлон|ізоляц|демпф|опора|гумк|резинк/i;

/** Лінія поливу з назви товару: тип і крок емітерів («… 20 см» → 20; крапельна трубка без кроку — 30 см) */
export function lineOf(name: string): LinePick | null {
  if (FITTING.test(name)) return null;
  const step = /(\d{2,3})\s*см/i.exec(name);
  if (/сліп|глух/i.test(name) && /16/.test(name)) return { kind: "pe", step: 0 };
  if (/щілин|щелев/i.test(name)) return { kind: "slot", step: step ? Number(step[1]) : 20 };
  if (/стрічк|лент/i.test(name) && /емітер|крапельн|капельн/i.test(name) && !/туман/i.test(name)) {
    return step ? { kind: "tape", step: Number(step[1]) } : null;
  }
  if (/^\s*(крапельна|капельная) трубка|трубка багаторічна.*емітер/i.test(name)) return { kind: "tube", step: step ? Number(step[1]) : 30 };
  return null;
}

/** Магістральна труба ПЕ: діаметр із назви «Поліетиленова труба … Ø25 мм» */
export function pipeMm(name: string): number | null {
  const m = /поліетиленова труба.*?Ø\s*(\d{2})\s*мм/i.exec(name);
  return m ? Number(m[1]) : null;
}

/** Крапельниця з назви: компенсована на N л/год; регульовані 0–70 не беремо — їх треба крутити вручну */
export function dripperLph(name: string): number | null {
  const m = /крапельниця компенсована.*?(\d+)\s*л\/год/i.exec(name);
  return m ? Number(m[1]) : null;
}

/** Шланг з назви: діаметр і довжина бухти («ф3/4"x1.5 мм, L= 30 м»); без «L=» — продається на метри, не беремо */
export function parseHose(name: string): { inch: string; length: number } | null {
  const len = /L\s*=\s*(\d+)\s*м/i.exec(name);
  const d = /(1\/2|3\/4|1)\s*["”]/.exec(name);
  if (!/шланг/i.test(name) || !len || !d || /розтяжн|пістолет/i.test(name)) return null;
  return { inch: d[1], length: Number(len[1]) };
}
