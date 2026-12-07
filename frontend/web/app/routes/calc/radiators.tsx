import { useMemo, useState } from "react";

import { Answer, CalcBoard, CalcShell, KitList, LeadBox, Tile, Warn } from "~/components/calc/Shell";
import { Choice, Slider } from "~/components/calc/Slider";
import { Select } from "~/components/ui";
import { useLang } from "~/i18n/react";
import { fill } from "~/lib/calc/backupPower.content";
import { CITIES } from "~/lib/calc/heating.content";
import { calcMeta, calcProducts, cheapest, numberFormat, priceOf, withSpecs } from "~/lib/calc/page";
import {
  MAX_SECTIONS,
  TYPICAL_SECTION,
  parseSection,
  parseSteel,
  realWatts,
  roomLoss,
  steelLength,
  type Room,
  type RoomLoss,
} from "~/lib/calc/radiators";
import { RADIATOR_TEXT, ROOM_TEMPLATES, WALLS, WATER, WINDOWS } from "~/lib/calc/radiators.content";
import { apiContext } from "~/lib/context.server";
import { pluralize } from "~/lib/format";
import type { RootData } from "~/root";

import type { Route } from "./+types/radiators";

const WARM = "#ea580c";
const COLD = "#2563eb";

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const category = "radiatory";
  const [bimetal, alu, ...steel] = await Promise.all([
    calcProducts(api, { category, kind: "bimetalevi" }),
    calcProducts(api, { category, kind: "aliuminiievi" }),
    ...["1", "2", "3"].map((page) => calcProducts(api, { category, kind: "stalevi", page })),
  ]);
  return {
    sections: withSpecs([...bimetal, ...alu], (p) => parseSection(p.name, p.first_variant?.attributes)),
    steel: withSpecs(steel.flat(), (p) => {
      const s = parseSteel(p.name);
      return s?.type === "22" ? s : null;
    }),
  };
}

export function meta({ matches }: Route.MetaArgs) {
  return calcMeta(RADIATOR_TEXT, "/calculators/radiators", matches[0]?.loaderData as RootData | undefined);
}

type Tx = (typeof RADIATOR_TEXT)["uk"];
type Kind = "section" | "steel";
const START = ROOM_TEMPLATES[0];

export default function Radiators({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = RADIATOR_TEXT[lang];
  const num = numberFormat(lang);

  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [cityId, setCityId] = useState("dnipro");
  const [room, setRoom] = useState<Room>({ ...START.room, outdoor: -23, indoor: 20 });
  const [kind, setKind] = useState<Kind>("section");
  const [low, setLow] = useState(false);
  const set = (change: Partial<Room>) => {
    setTemplateId(null);
    setRoom((r) => ({ ...r, ...change }));
  };

  const loss = useMemo(() => roomLoss(room), [room]);
  const radiators = room.windows;
  const each = loss.need / radiators;

  // секционный: самая выгодная секция по цене за ватт, число секций — от её паспорта
  const section = [...loaderData.sections]
    .filter((s) => (low ? s.height === 300 || s.height === 350 : s.height === 500))
    .sort((a, b) => priceOf(a.product) / a.w70 - priceOf(b.product) / b.w70)[0];
  const sectionW = realWatts(section?.w70 ?? TYPICAL_SECTION[low ? 350 : 500], 70, room.water, room.indoor);
  const sections = Math.max(3, Math.ceil(each / sectionW));
  // панельный: самый дешёвый нужной мощности
  const steelHeight = low ? 300 : 500;
  const panel = cheapest(
    loaderData.steel,
    (s) => s.height === steelHeight && realWatts(s.w50, 50, room.water, room.indoor) >= each,
  );
  const length = panel?.length ?? steelLength(each, steelHeight, room.water, room.indoor);
  const panelW = panel ? realWatts(panel.w50, 50, room.water, room.indoor) : each;

  const isSection = kind === "section";
  const size = isSection ? `${sections} ${pluralize(sections, tx.sections)}` : `${num(length)} ${tx.mm}`;
  const short = `${radiators > 1 ? `${radiators} × ` : ""}${size}`;
  const product = isSection ? section?.product : panel?.product;

  const comment = [
    `${tx.title} (${lang})`,
    `${room.area} м², ${room.height} м, ${tx.walls}: ${room.walls}, ${tx.windows}: ${room.windows} × ${room.windowWidth} м, U ${room.wallU}/${room.windowU}, ${room.outdoor} → ${room.indoor} °C, ${WATER.find((w) => w.value === room.water)?.label[lang]}`,
    `${tx.need}: ${num(loss.need)} ${tx.w}; ${isSection ? tx.bimetal : tx.steel}: ${short}`,
    product?.name ?? "",
  ].join("\n");

  return (
    <CalcShell
      tx={tx}
      templates={ROOM_TEMPLATES.map((t) => ({ id: t.id, name: t.name[lang] }))}
      active={templateId}
      onTemplate={(id) => {
        setTemplateId(id);
        setRoom((r) => ({ ...r, ...ROOM_TEMPLATES.find((t) => t.id === id)!.room }));
      }}
      answer={short}
      answerLabel={tx.mobileBar}
    >
      <CalcBoard
        label={tx.board}
        scene={<RoomScene room={room} loss={loss} sections={isSection ? sections : 0} length={length} low={low} tx={tx} num={num} label={short} />}
        controls={
          <>
            <Slider label={tx.area} unit="м²" value={room.area} min={4} max={60} onChange={(area) => set({ area })} />
            <Slider label={tx.height} unit="м" value={room.height} min={2.3} max={4} step={0.1} onChange={(height) => set({ height })} />
            <Slider label={tx.windows} value={room.windows} min={1} max={4} onChange={(windows) => set({ windows })} />
            <Slider label={tx.windowWidth} unit="м" value={room.windowWidth} min={0.6} max={3} step={0.1} onChange={(windowWidth) => set({ windowWidth })} />
            <div>
              <Slider label={tx.outdoor} unit="°C" value={room.outdoor} min={-32} max={-10} accent={COLD} format={(n) => String(n).replace("-", "−")}
                onChange={(outdoor) => {
                  setRoom((r) => ({ ...r, outdoor }));
                  setCityId("");
                }} />
              <Select
                aria-label={tx.city}
                value={cityId}
                className="mt-1"
                onChange={(e) => {
                  const city = CITIES.find((c) => c.id === e.target.value);
                  setCityId(e.target.value);
                  if (city) setRoom((r) => ({ ...r, outdoor: city.t }));
                }}
              >
                <option value="">{tx.city}</option>
                {CITIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name[lang]}
                  </option>
                ))}
              </Select>
            </div>
            <Slider label={tx.indoor} unit="°C" value={room.indoor} min={16} max={25} onChange={(indoor) => setRoom((r) => ({ ...r, indoor }))} />
            <div className="sm:col-span-2">
              <Choice label={tx.wallType} value={room.wallU} onChange={(wallU) => set({ wallU })} options={WALLS.map((w) => ({ value: w.value, label: w.label[lang] }))} />
            </div>
            <Choice label={tx.windowType} value={room.windowU} onChange={(windowU) => set({ windowU })} options={WINDOWS.map((w) => ({ value: w.value, label: w.label[lang] }))} />
            <Choice label={tx.walls} value={room.walls} onChange={(walls) => set({ walls })}
              options={[{ value: 1 as const, label: tx.walls1 }, { value: 2 as const, label: tx.walls2 }]} />
            <div className="flex flex-wrap gap-x-6 gap-y-2 sm:col-span-2">
              {(["coldTop", "coldFloor"] as const).map((key) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                  <input type="checkbox" checked={room[key]} onChange={(e) => set({ [key]: e.target.checked })} className="size-5" style={{ accentColor: WARM }} />
                  {tx[key]}
                </label>
              ))}
            </div>
            <div className="sm:col-span-2">
              <Choice label={tx.water} value={room.water} onChange={(water) => set({ water })} options={WATER.map((w) => ({ value: w.value, label: w.label[lang] }))} />
            </div>
            <Choice label={tx.type} value={kind} onChange={setKind} options={[{ value: "section", label: tx.bimetal }, { value: "steel", label: tx.steel }]} />
            <Choice label={tx.radHeight} value={low ? 1 : 0} onChange={(v) => setLow(v === 1)} options={[{ value: 0, label: tx.high }, { value: 1, label: tx.low }]} />
          </>
        }
        answer={
          <>
            <Answer label={isSection ? tx.bimetal : tx.steelLabel} value={isSection ? sections : num(length)} unit={isSection ? pluralize(sections, tx.sections) : tx.mm}>
              <p className="text-base font-semibold text-white">{radiators > 1 ? tx.perWindow : tx.oneRadiator}</p>
              <p>
                {isSection
                  ? fill(tx.totalSections, { n: sections * radiators, w: Math.round(sectionW) })
                  : fill(tx.steelText, { h: steelHeight, w: num(Math.round(panelW)) })}
              </p>
            </Answer>
            <dl className="grid grid-cols-2 gap-3">
              <Tile label={tx.need} value={`${num(loss.need)}\u00a0${tx.w}`} />
              <Tile label={tx.perM2} value={`${num(Math.round(loss.need / room.area))}\u00a0${tx.w}`} />
            </dl>
            <Losses loss={loss} tx={tx} num={num} />
            <div className="space-y-2">
              {isSection && sections > MAX_SECTIONS && <Warn text={tx.tooLong} />}
              {room.water <= 50 && <Warn text={tx.lowWater} />}
            </div>
          </>
        }
      />
      <KitList
        title={tx.kitTitle}
        text={product ? tx.kitText : tx.kitNone}
        items={
          product
            ? [{ label: isSection ? tx.bimetal : tx.steel, product, quantity: isSection ? sections * radiators : radiators, unit: isSection ? pluralize(sections * radiators, tx.sections) : tx.pcs }]
            : []
        }
        total={tx.kitTotal}
        links={[
          { to: "/catalog?category=radiatory", label: tx.linkRad },
          { to: "/catalog?category=armatura-radiatoriv", label: tx.linkArm },
          { to: "/calculators/heating", label: tx.linkBoiler },
        ]}
      />
      <LeadBox tx={tx} comment={comment} />
    </CalcShell>
  );
}

const parts = (loss: RoomLoss, tx: Tx) =>
  [
    { label: tx.lossWalls, w: loss.walls },
    { label: tx.lossWindows, w: loss.windows },
    { label: tx.lossAir, w: loss.air },
    { label: tx.lossTop, w: loss.top },
    { label: tx.lossFloor, w: loss.floor },
  ].filter((p) => p.w > 0);

function Losses({ loss, tx, num }: { loss: RoomLoss; tx: Tx; num: (n: number) => string }) {
  const rows = parts(loss, tx).sort((a, b) => b.w - a.w);
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-white p-4">
      <p className="text-sm text-muted">{tx.losses}</p>
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.label}>
            <span className="flex justify-between text-xs">
              <span>{r.label}</span>
              <span className="text-muted tabular-nums">
                {num(r.w)} {tx.w}, {Math.round((r.w / Math.max(1, loss.total)) * 100)}%
              </span>
            </span>
            <span className="mt-0.5 block h-2 rounded-full bg-surface">
              <span className="block h-2 rounded-full" style={{ width: `${(r.w / rows[0].w) * 100}%`, background: WARM }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Стена с окнами изнутри: под каждым окном радиатор нужной длины, секции можно пересчитать; слева — мороз за стеной */
function RoomScene({
  room,
  loss,
  sections,
  length,
  low,
  tx,
  num,
  label,
}: {
  room: Room;
  loss: RoomLoss;
  sections: number;
  length: number;
  low: boolean;
  tx: Tx;
  num: (n: number) => string;
  label: string;
}) {
  const W = 640;
  const H = 330;
  const floor = 286;
  const top = 44;
  const n = room.windows;
  const slot = (W - 60) / n;
  // одна шкала для окон и радиаторов, чтобы было видно, помещается ли радиатор под окно
  const meters = sections ? sections * 0.08 : length / 1000;
  const scale = Math.min(170, (slot - 16) / Math.max(room.windowWidth, meters));
  const ww = room.windowWidth * scale;
  const rw = meters * scale;
  const rh = low ? 46 : 66;
  const winH = 104;
  const hot = room.water >= 70 ? "#dc2626" : room.water >= 60 ? WARM : "#f59e0b";
  const thick = room.wallU <= 0.3 ? 18 : room.wallU <= 0.6 ? 11 : 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={label}>
      <rect width={W} height={H} fill="#fdf6ec" />
      <rect y={floor} width={W} height={H - floor} fill="#d6b88f" />
      <rect width={W} height={top - 14} fill={room.coldTop ? "#dbeafe" : "#efe3d1"} />
      {/* торец стены: утеплитель и холод снаружи */}
      <rect x={0} y={top - 14} width={30} height={floor - top + 14} fill={room.walls === 2 ? "#dbeafe" : "#efe3d1"} />
      {room.walls === 2 && thick > 0 && <rect x={22 - thick / 2} y={top - 14} width={thick / 2 + 2} height={floor - top + 14} fill="#fcd34d" />}
      <rect x={24} y={top - 14} width={6} height={floor - top + 14} fill="#a8a29e" />
      {Array.from({ length: n }, (_, i) => {
        const cx = 40 + slot * i + slot / 2;
        return (
          <g key={i}>
            <rect x={cx - ww / 2} y={top + 8} width={ww} height={winH} fill="#bfdbfe" stroke="#fff" strokeWidth={7} />
            <rect x={cx - ww / 2 - 4} y={top + 4} width={ww + 8} height={winH + 8} fill="none" stroke="#cbbfae" strokeWidth={2} />
            <path d={`M${cx} ${top + 8} v${winH}`} stroke="#fff" strokeWidth={room.windowU > 2.5 ? 9 : 5} />
            {[0.2, 0.42, 0.66, 0.85].map((k, j) => (
              <circle key={k} cx={cx - ww / 2 + ww * k} cy={top + 28 + ((j * 37) % 66)} r={3} fill="#fff" />
            ))}
            <rect x={cx - ww / 2 - 10} y={top + winH + 12} width={ww + 20} height={7} rx={2} fill="#fff" stroke="#cbbfae" />
            {sections ? (
              Array.from({ length: sections }, (_, s) => (
                <rect key={s} x={cx - rw / 2 + (rw / sections) * s + 1} y={floor - 14 - rh} width={rw / sections - 2} height={rh} rx={3} fill={hot} />
              ))
            ) : (
              <>
                <rect x={cx - rw / 2} y={floor - 14 - rh} width={rw} height={rh} rx={4} fill="#fff" stroke={hot} strokeWidth={4} />
                <path d={`M${cx - rw / 2 + 8} ${floor - 14 - rh / 2} h${Math.max(0, rw - 16)}`} stroke={hot} strokeWidth={rh - 24} strokeDasharray="3 5" opacity={0.45} />
              </>
            )}
            <text x={cx} y={H - 16} textAnchor="middle" className="text-[17px] font-bold" fill="#1c1917">
              {sections ? `${sections}` : `${num(length)} ${tx.mm}`}
            </text>
          </g>
        );
      })}
      <text x={40} y={22} className="text-[17px] font-bold" fill={COLD}>
        {String(room.outdoor).replace("-", "−")} °C
      </text>
      <text x={W - 16} y={22} textAnchor="end" className="text-[17px] font-bold" fill={WARM}>
        {room.indoor} °C, {num(loss.need)} {tx.w}
      </text>
    </svg>
  );
}
