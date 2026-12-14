// Калькулятор «Полив городу»: культури й площі → крапельна трубка, крани, крапельниці, дощувачі, вода на день.
// Тести — tests/garden.test.ts. Довідник культур і шаблони — garden.content.ts.

/** водопровід / бочка на підставці (самоплив) / насос зі свердловини чи колодязя */
export type Source = "mains" | "barrel" | "pump";

export interface Crop {
  /** «m2» — площа грядок; «pcs» — дерева, рахуємо штуками */
  unit: "m2" | "pcs";
  /** спосіб: крапельна трубка вздовж ряду / крапельниці під дерево / дощувач (газон) */
  method: "drip" | "tree" | "sprinkler";
  /** відстань між лініями трубки, м (на одну лінію — один ряд рослин) */
  row: number;
  /** крок крапельниць, см: частіше — для густих посадок */
  step: 20 | 25 | 30;
  /** вода в спеку: л на м² за добу (дерево — л на дерево) */
  litres: number;
}

export interface GardenInput {
  source: Source;
  /** від крана чи бочки до городу, м */
  distance: number;
  /** довжина грядки (ряду), м */
  bedLength: number;
  /** площа (м²) або кількість (шт.) кожної культури */
  areas: Record<string, number>;
}

export interface GardenResult {
  /** крапельна трубка з кроком 20 / 25 / 30 см, м */
  tube: Record<number, number>;
  tubeTotal: number;
  /** ліній трубки = стартових кранів */
  lines: number;
  emitters: number;
  /** компенсовані крапельниці під дерева */
  treeDrippers: number;
  sprinklers: number;
  /** імпульсний дощувач (далеко б'є) чи обертовий (маленький газон) */
  impulse: boolean;
  /** вода на добу в спеку, л: крапельний + дощувач */
  dripLitres: number;
  lawnLitres: number;
  /** подача всіх крапельниць разом, л/год */
  flow: number;
  /** на скільки черг (зон) ділити полив, щоб вистачило води з джерела */
  zones: number;
  /** скільки хвилин поливати кожну зону */
  minutes: number;
  /** бочка, щоб вистачило на день, л */
  barrel: number;
  /** магістраль уздовж торців грядок + підвід, м */
  header: number;
  /** шланг від крана до городу, м (бухта найближча більша) */
  hose: number;
}

/** Скільки води дає джерело, л/год: кран ½" на дачі, бочка на підставці 1 м, побутова насосна станція */
export const CAPACITY: Record<Source, number> = { mains: 1200, barrel: 300, pump: 2000 };
/** Крапельниця в трубці 16 мм — близько 2 л/год; компенсована під дерево — 8 л/год, по дві на дерево */
export const EMITTER_LPH = 2;
export const TREE_LPH = 8;
export const TREE_DRIPPERS = 2;
/** Обертовий дощувач поливає ~40 м², імпульсний — ~150 м² (з перекриттям кіл); подача ~ 600 і 1000 л/год */
const ROTARY = { area: 40, lph: 600 };
const IMPULSE = { area: 150, lph: 1000 };
export const BARRELS = [100, 200, 300, 500, 1000, 2000];
export const HOSES = [20, 30, 50];
/** запас трубки на підключення й повороти */
const SPARE = 1.05;

export function calculateGarden(i: GardenInput, crops: Record<string, Crop>): GardenResult {
  const tube: Record<number, number> = {};
  let lines = 0;
  let emitters = 0;
  let width = 0;
  let trees = 0;
  let lawn = 0;
  let dripLitres = 0;
  let lawnLitres = 0;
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
      const rows = Math.max(1, Math.ceil(amount / bed / c.row));
      // одна лінія на ряд: усього трубки = площа ÷ міжряддя, ряди не довші за грядку
      const metres = Math.ceil((amount / c.row) * SPARE - 1e-9);
      tube[c.step] = (tube[c.step] ?? 0) + metres;
      lines += rows;
      width += rows * c.row;
      emitters += Math.round((metres / SPARE) / (c.step / 100));
      dripLitres += amount * c.litres;
    }
  }
  const treeDrippers = trees * TREE_DRIPPERS;
  const flow = emitters * EMITTER_LPH + treeDrippers * TREE_LPH;
  const zones = flow > 0 ? Math.max(1, Math.ceil(flow / CAPACITY[i.source])) : 0;
  // зони однакові за подачею: кожна поливається стільки ж, скільки весь город за один раз
  const minutes = flow > 0 ? Math.round(((dripLitres / flow) * 60) / 5) * 5 : 0;
  const impulse = lawn > 60;
  const sprinklers = lawn > 0 ? Math.ceil(lawn / (impulse ? IMPULSE.area : ROTARY.area)) : 0;
  const total = dripLitres + lawnLitres;
  const tubeTotal = Object.values(tube).reduce((a, b) => a + b, 0);
  // магістраль іде вздовж торців грядок; дерева — окрема лінія до них (~ 3 м на дерево)
  const header = Math.ceil(width + trees * 3);
  const hoseNeed = i.source === "barrel" ? 0 : i.distance;
  return {
    tube,
    tubeTotal,
    lines,
    emitters,
    treeDrippers,
    sprinklers,
    impulse,
    dripLitres: Math.round(dripLitres),
    lawnLitres: Math.round(lawnLitres),
    flow: Math.round(flow),
    zones,
    minutes: Math.max(flow > 0 ? 15 : 0, minutes),
    barrel: total > 0 ? (BARRELS.find((b) => b >= total) ?? Math.ceil(total / 1000) * 1000) : 0,
    header,
    hose: total > 0 && (hoseNeed > 0 || lawn > 0) ? (HOSES.find((h) => h >= Math.max(hoseNeed, lawn > 0 ? 15 : 0)) ?? HOSES[HOSES.length - 1]) : 0,
  };
}

/** Час поливу газону: скільки хвилин має працювати кожен дощувач */
export function lawnMinutes(r: GardenResult): number {
  if (!r.sprinklers) return 0;
  const lph = (r.impulse ? IMPULSE.lph : ROTARY.lph) * r.sprinklers;
  return Math.max(10, Math.round(((r.lawnLitres / lph) * 60) / 5) * 5);
}

/** Крапельна трубка з назви: «… 16 мм 3 бар 200 м 20 см» → крок 20; без кроку в назві — 30 см */
export function tubeStep(name: string): number | null {
  if (!/^\s*(крапельна|капельная) трубка/i.test(name)) return null;
  const m = /(\d{2})\s*см/i.exec(name);
  return m ? Number(m[1]) : 30;
}

/** Шланг з назви: діаметр і довжина бухти («ф3/4"x1.5 мм, L= 30 м»); без «L=» — продається на метри, не беремо */
export function parseHose(name: string): { inch: string; length: number } | null {
  const len = /L\s*=\s*(\d+)\s*м/i.exec(name);
  const d = /(1\/2|3\/4|1)\s*["”]/.exec(name);
  if (!/шланг/i.test(name) || !len || !d || /розтяжн|пістолет/i.test(name)) return null;
  return { inch: d[1], length: Number(len[1]) };
}
