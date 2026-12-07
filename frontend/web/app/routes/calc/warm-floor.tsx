import { useMemo, useState } from "react";

import { Answer, CalcBoard, CalcShell, KitList, LeadBox, Tile, Warn } from "~/components/calc/Shell";
import { Choice, Slider } from "~/components/calc/Slider";
import { useLang } from "~/i18n/react";
import { fill } from "~/lib/calc/backupPower.content";
import { ELECTRIC_W, calculateFloor, isFloorPipe, parseCable, parseManifold, parseMat, pickElectric, type FloorInput, type FloorResult } from "~/lib/calc/floor";
import { COVERS, FLOOR_TEMPLATES, FLOOR_TEXT, LOSSES, type System } from "~/lib/calc/floor.content";
import { calcMeta, calcProducts, cheapest, numberFormat, withSpecs } from "~/lib/calc/page";
import { apiContext } from "~/lib/context.server";
import type { RootData } from "~/root";

import type { Route } from "./+types/warm-floor";

const WARM = "#ea580c";

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [pipes, floor, m1, m2] = await Promise.all([
    calcProducts(api, { category: "truby", kind: "tepla" }),
    calcProducts(api, { category: "tepla-pidloha" }),
    ...["1", "2"].map((page) => calcProducts(api, { category: "kolektory", kind: "z-vytratomiramy", page })),
  ]);
  const size = (n: number | null) => (n ? { size: n } : null);
  return {
    pipes: withSpecs([...pipes, ...floor], (p) => (isFloorPipe(p.name) ? {} : null)).slice(0, 60),
    manifolds: withSpecs([...m1, ...m2], (p) => {
      const ports = parseManifold(p.name);
      return ports ? { ports } : null;
    }),
    mats: withSpecs(floor, (p) => size(parseMat(p.name))),
    cables: withSpecs(floor, (p) => size(parseCable(p.name))),
  };
}

export function meta({ matches }: Route.MetaArgs) {
  return calcMeta(FLOOR_TEXT, "/calculators/warm-floor", matches[0]?.loaderData as RootData | undefined);
}

const START = FLOOR_TEMPLATES[0];
/** Колекторы делают до 12 выходов; больше контуров — второй коллектор */
const MAX_PORTS = 12;

export default function WarmFloor({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = FLOOR_TEXT[lang];
  const num = numberFormat(lang);

  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [system, setSystem] = useState<System>(START.system);
  const [input, setInput] = useState<FloorInput>(START.input);
  const [lay, setLay] = useState<"mat" | "cable">("mat");
  const set = (change: Partial<FloorInput>) => {
    setTemplateId(null);
    setInput((i) => ({ ...i, ...change }));
  };
  const r = useMemo(() => calculateFloor(input), [input]);
  const water = system === "water";
  const ok = r.area > 0;

  const boxes = Math.max(1, Math.ceil(r.loops / MAX_PORTS));
  const ports = Math.max(2, Math.ceil(r.loops / boxes));
  const pipe = cheapest(loaderData.pipes, () => true);
  const manifold = cheapest(loaderData.manifolds, (m) => m.ports === ports);

  const isMat = lay === "mat";
  const heater = isMat ? pickElectric(loaderData.mats, r.area) : pickElectric(loaderData.cables, r.area * ELECTRIC_W);
  const watts = heater ? heater.item.size * heater.quantity * (isMat ? 160 : 1) : Math.round(r.area * ELECTRIC_W);
  const times = heater && heater.quantity > 1 ? `${heater.quantity} × ` : "";
  const heaterSize = heater ? `${times}${num(heater.item.size, 1)}` : num(isMat ? r.area : watts, 1);

  const kit = water
    ? [
        pipe && { label: tx.kitPipe, product: pipe.product, quantity: r.pipe, unit: tx.m },
        manifold && { label: fill(tx.kitManifold, { n: ports }), product: manifold.product, quantity: boxes, unit: tx.pcs },
      ].filter((x) => !!x)
    : heater
      ? [{ label: isMat ? tx.elLabelMat : tx.elLabelCable, product: heater.item.product, quantity: heater.quantity, unit: tx.pcs }]
      : [];
  const loopsText = fill(tx.loopsText, { n: r.loops, l: r.loopLength });
  const short = !ok ? tx.nothing : water ? `${num(r.pipe)} ${tx.m}, ${loopsText}` : `${heaterSize} ${isMat ? "м²" : tx.w}`;

  const comment = [
    `${tx.title} (${lang}): ${water ? tx.water : tx.electric}`,
    `${input.width} × ${input.length} м, ${tx.furniture} ${input.furniture} м², ${COVERS.find((c) => c.value === input.cover)?.label[lang]}, ${input.indoor} °C`,
    water ? `${tx.step} ${input.step} см, ${short}, ${tx.manifold} ${input.manifold} м, ${fill(tx.supplyText, { t: r.supply })}` : `${isMat ? tx.mat : tx.cable}: ${short}, ${watts} ${tx.w}`,
  ].join("\n");

  return (
    <CalcShell
      tx={tx}
      templates={FLOOR_TEMPLATES.map((t) => ({ id: t.id, name: t.name[lang] }))}
      active={templateId}
      onTemplate={(id) => {
        const tpl = FLOOR_TEMPLATES.find((t) => t.id === id)!;
        setTemplateId(id);
        setSystem(tpl.system);
        setInput(tpl.input);
      }}
      answer={short}
      answerLabel={tx.mobileBar}
    >
      <CalcBoard
        label={tx.board}
        scene={<PlanScene input={input} r={r} water={water} label={short} num={num} />}
        controls={
          <>
            <div className="sm:col-span-2">
              <Choice label={tx.system} value={system} options={[{ value: "water", label: tx.water }, { value: "electric", label: tx.electric }]}
                onChange={(s: System) => {
                  setTemplateId(null);
                  setSystem(s);
                }} />
            </div>
            <Slider label={tx.width} unit="м" value={input.width} min={1} max={12} step={0.1} onChange={(width) => set({ width })} />
            <Slider label={tx.length} unit="м" value={input.length} min={1} max={15} step={0.1} onChange={(length) => set({ length })} />
            <Slider label={tx.furniture} unit="м²" hint={tx.furnitureHint} value={input.furniture} min={0} max={Math.max(1, Math.floor(input.width * input.length * 0.7))} step={0.5}
              accent="#78716c" onChange={(furniture) => set({ furniture })} />
            {water ? (
              <>
                <Slider label={tx.manifold} unit="м" hint={tx.manifoldHint} value={input.manifold} min={0} max={25} onChange={(manifold) => set({ manifold })} />
                <Choice label={tx.step} value={input.step} onChange={(step) => set({ step })}
                  options={([10, 15, 20] as const).map((s) => ({ value: s, label: `${s} см`, icon: <StepIcon step={s} /> }))} />
                <Choice label={tx.cover} value={input.cover} onChange={(cover) => set({ cover })} options={COVERS.map((c) => ({ value: c.value, label: c.label[lang] }))} />
                <div className="sm:col-span-2">
                  <Choice label={tx.loss} value={input.loss} onChange={(loss) => set({ loss })} options={LOSSES.map((l) => ({ value: l.value, label: l.label[lang] }))} />
                </div>
                <Slider label={tx.indoor} unit="°C" value={input.indoor} min={16} max={26} onChange={(indoor) => set({ indoor })} />
                <label className="flex cursor-pointer items-center gap-2 self-center text-sm">
                  <input type="checkbox" checked={input.bath} onChange={(e) => set({ bath: e.target.checked })} className="size-5" style={{ accentColor: WARM }} />
                  {tx.bath}
                </label>
              </>
            ) : (
              <Choice label={tx.lay} value={lay} onChange={setLay} options={[{ value: "mat", label: tx.mat }, { value: "cable", label: tx.cable }]} />
            )}
          </>
        }
        answer={
          !ok ? (
            <p className="rounded-[var(--radius-card)] border border-dashed border-line p-5">{tx.nothing}</p>
          ) : water ? (
            <>
              <Answer label={tx.pipeLabel} value={num(r.pipe)} unit={tx.m}>
                <p className="text-base font-semibold text-white">{loopsText}</p>
                <p>{fill(tx.areaText, { a: num(r.area, 1) })}</p>
                <p>{fill(tx.supplyText, { t: r.supply })}</p>
              </Answer>
              <dl className="grid grid-cols-2 gap-3">
                <Tile label={tx.enough} value={r.enough ? tx.yes : tx.no} />
                <Tile label={tx.surface} value={`${num(r.surface, 1)}\u00a0°C`} />
                <Tile label={tx.perM2} value={`${r.perM2}\u00a0${tx.w}`} />
                <Tile label={tx.flow} value={`${num(r.flow, 1)}\u00a0${tx.flowUnit}`} />
                <Tile label={tx.loops} value={String(r.loops)} />
                <Tile label={tx.staples} value={`${num(r.staples)}\u00a0${tx.pcs}`} />
                <Tile label={tx.film} value={`${num(Math.ceil(input.width * input.length))}\u00a0м²`} />
                <Tile label={tx.edge} value={`${r.perimeter}\u00a0${tx.m}`} />
              </dl>
              <div className="space-y-2">
                {!r.enough && <Warn text={fill(tx.notEnough, { limit: r.limit })} />}
                {r.supply > 55 && <Warn text={fill(tx.tooHot, { t: r.supply })} />}
              </div>
            </>
          ) : (
            <>
              <Answer label={isMat ? tx.elLabelMat : tx.elLabelCable} value={heaterSize} unit={isMat ? "м²" : tx.w}>
                <p>{fill(tx.elText, { a: num(r.area, 1), w: num(watts) })}</p>
              </Answer>
              <dl className="grid grid-cols-2 gap-3">
                <Tile label={tx.elAmps} value={`${num(watts / 230, 1)}\u00a0${tx.ampsUnit}`} />
                <Tile label={tx.elDay} value={`${num((watts * 8) / 1000, 1)}\u00a0${tx.kwh}`} />
              </dl>
              <div className="space-y-2">
                <Warn text={tx.elMain} />
                <Warn text={tx.elSafety} />
              </div>
            </>
          )
        }
      />
      {ok && (
        <KitList
          title={tx.kitTitle}
          text={!kit.length ? tx.kitNone : water ? tx.kitWater : tx.kitElectric}
          items={kit}
          total={tx.kitTotal}
          links={
            water
              ? [
                  { to: "/catalog?category=tepla-pidloha", label: tx.linkFloor },
                  { to: "/catalog?category=kolektory&kind=vuzly", label: tx.linkMix },
                  { to: "/catalog?category=kolektory&kind=shafy", label: tx.linkBox },
                  { to: "/calculators/radiators", label: tx.linkRad },
                ]
              : [{ to: `/catalog?search=${encodeURIComponent("терморегулятор")}`, label: tx.linkThermo }]
          }
        />
      )}
      <LeadBox tx={tx} comment={comment} />
    </CalcShell>
  );
}

function StepIcon({ step }: { step: number }) {
  const gap = step * 0.6;
  return (
    <svg viewBox="0 0 40 24" className="h-6 w-10" aria-hidden>
      {Array.from({ length: Math.floor(38 / gap) }, (_, i) => (
        <path key={i} d={`M${2 + gap / 2 + i * gap} 3v18`} stroke={WARM} strokeWidth={2} strokeLinecap="round" />
      ))}
    </svg>
  );
}

const LOOP_COLORS = ["#dc2626", "#ea580c", "#d97706", "#be123c"];

/** План сверху в масштабе: мебель без обогрева и змейка трубы с настоящим шагом, каждый контур своим цветом */
function PlanScene({ input, r, water, label, num }: { input: FloorInput; r: FloorResult; water: boolean; label: string; num: (n: number, d?: number) => string }) {
  const W = 640;
  const H = 340;
  // длинная сторона — по горизонтали
  const long = Math.max(input.width, input.length);
  const short = Math.min(input.width, input.length);
  const k = Math.min((W - 110) / long, (H - 70) / short);
  const w = long * k;
  const h = short * k;
  const x0 = (W - w) / 2;
  const y0 = (H - h) / 2 - 8;
  const shelf = Math.min(h * 0.8, (input.furniture / long) * k);
  const pad = Math.min(10, h * 0.05);
  const top = y0 + shelf + pad;
  const bottom = y0 + h - pad;
  const step = ((water ? input.step : 11) / 100) * k;
  const loops = water ? Math.max(1, r.loops) : 1;
  const band = (w - pad * 2) / loops;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={label}>
      <rect width={W} height={H} fill="#f5f1ea" />
      <rect x={x0 - 7} y={y0 - 7} width={w + 14} height={h + 14} fill="#a8a29e" />
      <rect x={x0} y={y0} width={w} height={h} fill={water && input.cover !== "tile" ? "#f3dfc1" : "#fff"} />
      {shelf > 0 && (
        <>
          <rect x={x0} y={y0} width={w} height={shelf} fill="#d6d3d1" />
          {[1, 2, 3].map((i) => (
            <path key={i} d={`M${x0 + (w * i) / 4} ${y0} v${shelf}`} stroke="#a8a29e" strokeWidth={2} />
          ))}
        </>
      )}
      {r.area > 0 &&
        Array.from({ length: loops }, (_, l) => {
          const from = x0 + pad + band * l + step / 2;
          const count = Math.max(2, Math.floor((band - step * 0.4) / step));
          let d = `M${from.toFixed(1)} ${bottom}`;
          for (let i = 0; i < count; i++) {
            const x = from + i * step;
            d += i % 2 ? `V${bottom.toFixed(1)}` : `V${top.toFixed(1)}`;
            if (i < count - 1) d += `H${(x + step).toFixed(1)}`;
          }
          return (
            <path key={l} d={d} fill="none" stroke={LOOP_COLORS[l % LOOP_COLORS.length]} strokeWidth={Math.min(5, Math.max(1.4, step * 0.28))} strokeLinejoin="round" strokeLinecap="round" opacity={0.9} />
          );
        })}
      <text x={W / 2} y={y0 + h + 32} textAnchor="middle" className="text-[17px] font-bold" fill="#44403c">
        {num(long, 1)} м
      </text>
      <text x={x0 - 16} y={y0 + h / 2} textAnchor="end" className="text-[17px] font-bold" fill="#44403c">
        {num(short, 1)} м
      </text>
      <g>
        <rect x={W / 2 - 62} y={(top + bottom) / 2 - 20} width={124} height={40} rx={20} fill="#1c1917" />
        <text x={W / 2} y={(top + bottom) / 2 + 7} textAnchor="middle" className="text-[19px] font-bold" fill="#fff">
          {num(r.area, 1)} м²
        </text>
      </g>
    </svg>
  );
}
