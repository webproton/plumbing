import { Bath, Droplets, ShowerHead, Sprout, Toilet, WashingMachine, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Answer, CalcBoard, CalcShell, KitList, LeadBox, Tile, Warn } from "~/components/calc/Shell";
import { Choice, CountTile, Slider, WATER_TONE } from "~/components/calc/Slider";
import { Link, useLang } from "~/i18n/react";
import { fill } from "~/lib/calc/backupPower.content";
import { calcMeta, calcProducts, cheapest, numberFormat, toNumber, withSpecs, type Spec } from "~/lib/calc/page";
import { calculatePump, headAt, parsePump, pumpFits, type PumpInput, type PumpResult, type PumpSpec } from "~/lib/calc/pump";
import { PUMP_TEMPLATES, PUMP_TEXT, SOURCES, TAPS } from "~/lib/calc/pump.content";
import { apiContext } from "~/lib/context.server";
import type { ProductListItem } from "~/lib/types";
import type { RootData } from "~/root";

import type { Route } from "./+types/pump";

const WATER = "#0284c7";
const ICONS: Record<string, LucideIcon> = {
  sink: Droplets,
  basin: Bath,
  shower: ShowerHead,
  wc: Toilet,
  washer: WashingMachine,
  hose: Sprout,
};

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [wells, stations, boost, tanks] = await Promise.all(
    ["sverdlovynni", "stantsii", "pidvyshchennia", "hidroakumuliatory"].map((kind) => calcProducts(api, { category: "nasosy", kind })),
  );
  const pump = (p: ProductListItem) => parsePump(p.name, p.first_variant?.attributes);
  return {
    // вибрационный насос не работает с реле и баком — только наполнить бочку
    well: withSpecs(wells, (p) => (/вібр|дренаж|фекал/i.test(p.name) ? null : pump(p))),
    // только станции с баком: у мини-станций бак 1–2 л, насос щёлкает на каждый стакан воды
    station: withSpecs(stations, (p) => (/auto|бак|24\s?[lл]/i.test(p.name) && !/міні|част|інтел/i.test(p.name) ? pump(p) : null)),
    boost: withSpecs(boost, pump),
    tanks: withSpecs(tanks, (p) => {
      const litres = /^гідроакум/i.test(p.name) ? toNumber(/(\d+)\s*[lл](?![а-яіїє])/i.exec(p.name)?.[1]) : null;
      return litres ? { litres } : null;
    }),
  };
}

export function meta({ matches }: Route.MetaArgs) {
  return calcMeta(PUMP_TEXT, "/calculators/pump", matches[0]?.loaderData as RootData | undefined);
}

type Tx = (typeof PUMP_TEXT)["uk"];
const START = PUMP_TEMPLATES[0];

export default function Pump({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = PUMP_TEXT[lang];
  const num = numberFormat(lang);

  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [input, setInput] = useState(START.input);
  const [taps, setTaps] = useState(START.taps);
  const set = (change: Partial<PumpInput>) => {
    setTemplateId(null);
    setInput((i) => ({ ...i, ...change }));
  };
  const flow = Object.entries(taps).reduce((sum, [id, n]) => sum + TAPS[id].lpm * n, 0);
  const full = useMemo<PumpInput>(() => ({ ...input, flow }), [input, flow]);
  const r = useMemo(() => calculatePump(full), [full]);

  const boost = input.source === "boost";
  const ok = flow > 0 && r.head > 0;
  const from = boost ? loaderData.boost : r.surface ? loaderData.station : loaderData.well;
  // шнековые и вихревые дешевле, но рассчитаны на короткую работу — только если центробежного нет
  const pump = ok
    ? (cheapest<PumpSpec>(from, (p) => p.curve > 1 && pumpFits(p, r, flow)) ?? cheapest<PumpSpec>(from, (p) => pumpFits(p, r, flow)))
    : undefined;
  const needTank = r.tankLitres > (r.surface ? 24 : 0);
  // большого бака в каталоге может не быть — тогда два поменьше
  const tankOf = (litres: number) => cheapest(loaderData.tanks, (t) => t.litres >= litres && t.litres <= litres * 1.6);
  const one = ok && needTank ? tankOf(r.tankLitres) : undefined;
  const tank = one ?? (ok && needTank ? tankOf(r.tankLitres / 2) : undefined);
  const kit = [
    pump && { label: r.surface ? tx.kitStation : tx.kitPump, product: pump.product, quantity: 1, unit: tx.pcs },
    tank && { label: tx.kitTank, product: tank.product, quantity: one ? 1 : 2, unit: tx.pcs },
  ].filter((x) => !!x);
  const short = flow <= 0 ? tx.nothing : ok ? fill(tx.need, { head: r.head, flow }) : tx.boostEnough;

  const comment = [
    `${tx.title} (${lang})`,
    `${SOURCES.find((s) => s.value === input.source)?.label[lang]}; ${tx.depth} ${input.depth} м; ${tx.distance} ${input.distance} м; ${tx.height} ${input.height} м; ${input.bar} бар${boost ? `; ${tx.inlet} ${input.inlet} бар` : ""}`,
    Object.entries(taps)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => `${TAPS[id].name[lang]} ×${n}`)
      .join(", "),
    `${short}; ${tx.tank} ${r.tankLitres} л; ${tx.pipe} ${r.pipe} мм`,
    pump ? pump.product.name : "",
  ].join("\n");

  return (
    <CalcShell
      tx={tx}
      templates={PUMP_TEMPLATES.map((t) => ({ id: t.id, name: t.name[lang] }))}
      active={templateId}
      onTemplate={(id) => {
        const tpl = PUMP_TEMPLATES.find((t) => t.id === id)!;
        setTemplateId(id);
        setInput(tpl.input);
        setTaps(tpl.taps);
      }}
      answer={short}
      answerLabel={tx.mobileBar}
    >
      <CalcBoard
        label={tx.board}
        scene={<WaterScene input={full} r={r} label={short} />}
        controls={
          <>
            <div className="sm:col-span-2">
              <Choice label={tx.source} value={input.source} onChange={(source) => set({ source, depth: source === "dug" ? 6 : source === "well" ? 25 : 0 })}
                options={SOURCES.map((s) => ({ value: s.value, label: s.label[lang] }))} />
            </div>
            {boost ? (
              <Slider label={tx.inlet} unit="бар" hint={tx.inletHint} value={input.inlet} min={0.2} max={3} step={0.1} accent={WATER} onChange={(inlet) => set({ inlet })} />
            ) : (
              <>
                <Slider label={tx.depth} unit="м" hint={tx.depthHint} value={input.depth} min={2} max={input.source === "dug" ? 20 : 120} accent={WATER} onChange={(depth) => set({ depth })} />
                <Slider label={tx.distance} unit="м" value={input.distance} min={1} max={100} accent={WATER} onChange={(distance) => set({ distance })} />
                <Slider label={tx.height} unit="м" value={input.height} min={1} max={12} step={0.5} accent={WATER} onChange={(height) => set({ height })} />
              </>
            )}
            <Slider label={tx.bar} unit="бар" hint={tx.barHint} value={input.bar} min={1.5} max={4} step={0.1} accent={WATER} onChange={(bar) => set({ bar })} />
            <fieldset className="min-w-0 sm:col-span-2">
              <legend className="text-sm text-muted">{tx.taps}</legend>
              <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Object.entries(TAPS).map(([id, t]) => (
                  <CountTile key={id} icon={ICONS[id]} name={t.name[lang]} note={fill(tx.flowValue, { flow: t.lpm })} qty={taps[id] ?? 0}
                    more={tx.more} less={tx.less} tone={WATER_TONE}
                    onQty={(n) => {
                      setTemplateId(null);
                      setTaps({ ...taps, [id]: Math.max(0, n) });
                    }} />
                ))}
              </ul>
            </fieldset>
          </>
        }
        answer={
          ok ? (
            <>
              <Answer label={tx.needHead} value={r.head} unit="м">
                <p className="text-base font-semibold text-white">{fill(tx.needFlow, { flow })}</p>
                <p>{boost ? tx.boostText : r.surface ? tx.surfaceYes : tx.surfaceNo}</p>
              </Answer>
              <HeadSplit r={r} tx={tx} num={num} />
              <dl className="grid grid-cols-2 gap-3">
                {boost ? (
                  <Tile label={tx.flow} value={fill(tx.flowValue, { flow })} />
                ) : (
                  <>
                    <Tile label={tx.tank} value={fill(tx.tankValue, { l: r.tankLitres })} />
                    <Tile label={tx.reserve} value={fill(tx.reserveValue, { l: r.reserve })} />
                    <Tile label={tx.pipe} value={fill(tx.pipeValue, { d: r.pipe })} />
                    <Tile label={tx.relay} value={fill(tx.relayValue, { on: num(r.relayOn, 1), off: num(r.relayOff, 1) })} />
                  </>
                )}
              </dl>
              {!boost && (
                <div className="space-y-2">
                  {input.source === "well" && <Warn text={fill(tx.warnDebit, { flow })} />}
                  {input.source === "well" && !r.surface && <Warn text={tx.warnCasing} />}
                  <Warn text={tx.warnDry} />
                </div>
              )}
            </>
          ) : (
            <p className="rounded-[var(--radius-card)] border border-dashed border-line p-5">{short}</p>
          )
        }
      />

      {ok && pump && (
        <section className="mt-6 rounded-[var(--radius-card)] border border-line bg-white p-5" aria-labelledby="curve">
          <h2 id="curve" className="font-semibold">
            {tx.chartTitle}
          </h2>
          <p className="mb-3 text-sm text-muted">{pump.product.name}</p>
          <CurveChart pump={pump} need={r.head} flow={flow} tx={tx} />
        </section>
      )}
      {ok && (
        <KitList
          title={tx.kitTitle}
          text={pump ? tx.kitText : tx.kitNone}
          items={kit}
          total={tx.kitTotal}
          links={
            boost
              ? [{ to: "/catalog?category=nasosy&kind=pidvyshchennia", label: tx.linkBoost }]
              : [
                  r.surface
                    ? { to: "/catalog?category=nasosy&kind=stantsii", label: tx.linkStation }
                    : { to: "/catalog?category=nasosy&kind=sverdlovynni", label: tx.linkWell },
                  { to: "/catalog?category=nasosy&kind=hidroakumuliatory", label: tx.linkTank },
                ]
          }
        />
      )}
      {ok && !boost && (
        <p className="mt-4 text-sm text-muted">
          {tx.power}{" "}
          <Link to="/calculators/backup-power" className="font-medium text-brand-700 hover:underline">
            {tx.powerLink}
          </Link>
        </p>
      )}
      {flow > 0 && <LeadBox tx={tx} comment={comment} accent="#7dd3fc" />}
    </CalcShell>
  );
}

/** Напор одной полосой: сколько уходит на подъём, трубу и давление */
function HeadSplit({ r, tx, num }: { r: PumpResult; tx: Tx; num: (n: number, d?: number) => string }) {
  const parts = [
    { label: tx.splitLift, value: r.lift, color: "#075985" },
    { label: tx.splitPipe, value: r.friction, color: "#94a3b8" },
    { label: tx.splitBar, value: r.pressure, color: "#38bdf8" },
  ].filter((p) => p.value > 0);
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-white p-4">
      <p className="text-sm text-muted">{tx.split}</p>
      <div className="mt-3 flex h-4 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {parts.map((p) => (
          <span key={p.label} style={{ flexGrow: p.value, background: p.color }} />
        ))}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="size-3 rounded-sm" style={{ background: p.color }} aria-hidden />
            {p.label}
            <span className="ml-auto font-semibold tabular-nums">{num(p.value, 1)} м</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Кривая подобранного насоса и точка, которая нужна: видно запас */
function CurveChart({ pump, need, flow, tx }: { pump: Spec<PumpSpec>; need: number; flow: number; tx: Tx }) {
  const W = 900;
  const H = 230;
  const L = 48;
  const B = 34;
  const x = (q: number) => L + (q / pump.maxFlow) * (W - L - 16);
  const y = (h: number) => 14 + (1 - h / (pump.maxHead * 1.05)) * (H - B - 14);
  const line = Array.from({ length: 41 }, (_, i) => (pump.maxFlow * i) / 40)
    .map((q, i) => `${i ? "L" : "M"}${x(q).toFixed(1)} ${y(headAt(pump, q)).toFixed(1)}`)
    .join("");
  const left = x(flow) > W * 0.6;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${tx.chartTitle}: ${Math.round(headAt(pump, flow))} м, ${flow} л`}>
      <path d={`${line} L${x(0)} ${y(0)}Z`} fill={WATER} opacity={0.1} />
      <path d={line} stroke={WATER} strokeWidth={3} fill="none" />
      <path d={`M${L} ${y(need)} H${x(flow)} V${y(0)}`} stroke="#1c1917" strokeDasharray="6 5" strokeWidth={2} fill="none" />
      <circle cx={x(flow)} cy={y(need)} r={7} fill="#1c1917" />
      <circle cx={x(flow)} cy={y(headAt(pump, flow))} r={6} fill="#fff" stroke={WATER} strokeWidth={3} />
      <text x={x(flow) + (left ? -14 : 14)} y={y(need) + 24} textAnchor={left ? "end" : "start"} className="text-[15px] font-semibold" fill="#1c1917">
        {tx.chartNeed} {need} м
      </text>
      {[0, Math.round(pump.maxHead / 2), pump.maxHead].map((h) => (
        <text key={h} x={L - 8} y={y(h) + 5} textAnchor="end" className="fill-muted text-[14px]">
          {h}
        </text>
      ))}
      {[flow, pump.maxFlow].map((q) => (
        <text key={q} x={x(q)} y={H - 12} textAnchor={q === pump.maxFlow ? "end" : "middle"} className="fill-muted text-[14px]">
          {q === pump.maxFlow ? `${q}, ${tx.chartAxis}` : q}
        </text>
      ))}
    </svg>
  );
}

/** Разрез участка: источник с уровнем воды, насос, труба до дома, бак и самый высокий кран */
function WaterScene({ input, r, label }: { input: PumpInput; r: PumpResult; label: string }) {
  const W = 640;
  const H = 340;
  const ground = 170;
  const boost = input.source === "boost";
  const dug = input.source === "dug";
  const wx = 170;
  const bore = dug ? 64 : 26;
  const level = ground + 26 + 96 * Math.min(1, input.depth / (dug ? 20 : 80));
  const bottom = Math.min(H - 8, level + 44);
  const hx = 330 + Math.min(70, input.distance * 0.8);
  const tapY = ground - 22 - Math.min(96, input.height * 9);
  const pipe = { stroke: WATER, strokeWidth: 7, fill: "none", strokeLinejoin: "round" as const };
  const open = input.flow > 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={label}>
      <rect width={W} height={ground} fill="#e8f4fb" />
      <rect y={ground} width={W} height={H - ground} fill="#b99b78" />
      <rect y={ground} width={W} height={10} fill="#7c9a5c" />
      <rect y={ground + 96} width={W} height={H - ground - 96} fill="#a68763" />

      {/* дом в разрезе */}
      <path d={`M${hx - 18} 62 L${hx + 100} 12 L${hx + 218} 62Z`} fill="#64748b" />
      <rect x={hx} y={60} width={200} height={ground - 60} fill="#fff" stroke="#94a3b8" strokeWidth={6} />
      <path d={`M${hx} 114 H${hx + 200}`} stroke="#cbd5e1" strokeWidth={4} />

      {!boost && (
        <>
          <rect x={wx - bore / 2} y={ground - 16} width={bore} height={bottom - ground + 16} fill="#e7e5e4" stroke="#78716c" strokeWidth={4} />
          <rect x={wx - bore / 2 + 2} y={level} width={bore - 4} height={bottom - level - 2} fill="#38bdf8" />
          {/* глубина до воды */}
          <path d={`M${wx - bore / 2 - 22} ${ground + 10} V${level} M${wx - bore / 2 - 30} ${level} h16`} stroke="#fff" strokeWidth={2.5} fill="none" />
          <text x={wx - bore / 2 - 36} y={(ground + level) / 2 + 12} textAnchor="end" className="text-[19px] font-bold" fill="#fff">
            {input.depth} м
          </text>
          <path d={`M${wx} ${bottom - 14} V${ground + 40} H${hx + 40} V${ground - 12}`} {...pipe} />
          {!r.surface && <rect x={wx - 8} y={bottom - 36} width={16} height={30} rx={4} fill="#1e293b" />}
          <text x={(wx + hx) / 2 + 40} y={ground + 64} textAnchor="middle" className="text-[17px] font-semibold" fill="#fff">
            {input.distance} м
          </text>
        </>
      )}
      {boost && <path d={`M0 ${ground + 46} H${hx + 40} V${ground - 12}`} {...pipe} />}

      {/* насос или бак внизу, стояк и самый высокий кран */}
      <path d={`M${hx + 40} ${ground - 12} H${hx + 150} V${tapY} H${hx + 170}`} {...pipe} />
      {boost || r.surface ? (
        <g>
          <rect x={hx + 52} y={ground - 28} width={34} height={24} rx={6} fill="#1e293b" />
          <circle cx={hx + 69} cy={ground - 16} r={6} fill="#38bdf8" />
        </g>
      ) : null}
      {!boost && (
        <g>
          <rect x={hx + 94} y={ground - 46} width={40} height={40} rx={14} fill="#0369a1" />
          <text x={hx + 114} y={ground - 21} textAnchor="middle" className="text-[13px] font-bold" fill="#fff">
            {r.tankLitres || ""}
          </text>
        </g>
      )}
      <path d={`M${hx + 168} ${tapY - 8} v14`} stroke="#1e293b" strokeWidth={8} strokeLinecap="round" />
      {open && <path d={`M${hx + 170} ${tapY + 14} v20`} stroke="#38bdf8" strokeWidth={5} strokeLinecap="round" strokeDasharray="5 8" />}
      <text x={hx + 22} y={94} className="text-[20px] font-bold" fill={WATER}>
        {String(input.bar).replace(".", ",")} бар
      </text>
      {boost ? (
        <text x={40} y={ground + 34} className="text-[19px] font-bold" fill="#fff">
          {String(input.inlet).replace(".", ",")} бар
        </text>
      ) : (
        <text x={hx - 16} y={tapY + 6} textAnchor="end" className="text-[17px] font-semibold" fill="#334155">
          {String(input.height).replace(".", ",")} м
        </text>
      )}
    </svg>
  );
}
