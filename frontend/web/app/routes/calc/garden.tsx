import { Plus, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Answer, CalcBoard, CalcShell, KitList, LeadBox, Tile, Warn } from "~/components/calc/Shell";
import { Choice, Slider } from "~/components/calc/Slider";
import { Link, useLang } from "~/i18n/react";
import { fill } from "~/lib/calc/backupPower.content";
import { CAPACITY, calculateGarden, lawnMinutes, parseHose, tubeStep, type GardenInput, type GardenResult } from "~/lib/calc/garden";
import { CROPS, GARDEN_TEMPLATES, GARDEN_TEXT, SOURCES } from "~/lib/calc/garden.content";
import { calcMeta, calcProducts, cheapest, withSpecs } from "~/lib/calc/page";
import { apiContext } from "~/lib/context.server";
import type { RootData } from "~/root";

import type { Route } from "./+types/garden";

const GREEN = "#15803d";

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [drip, hoses, sprinklers] = await Promise.all(
    ["krapelnyi-polyv", "shlanhy-dlia-polyvu", "zroshuvachi-pistolety"].map((category) => calcProducts(api, { category })),
  );
  const named = (rx: RegExp) => (p: { name: string }) => (rx.test(p.name) ? {} : null);
  return {
    tubes: withSpecs(drip, (p) => {
      const step = tubeStep(p.name);
      return step ? { step } : null;
    }),
    starters: withSpecs(drip, (p) => (/трубк/i.test(p.name) && /стартов|мінікран/i.test(p.name) && !/редукц|прохідн/i.test(p.name) ? {} : null)),
    treeDrippers: withSpecs(drip, named(/крапельниця компенсован/i)),
    hoses: withSpecs(hoses, (p) => parseHose(p.name)),
    rotary: withSpecs(sprinklers, named(/зрошувач оберт/i)),
    impulse: withSpecs(sprinklers, named(/(дощувач|зрошувач|розпилювач) імпульс/i)),
    connectors: withSpecs(sprinklers, (p) => {
      const m = /конектор швидкознімний (?!"аквастоп").*?(1\/2|3\/4)"/i.exec(p.name);
      return m ? { inch: m[1] } : null;
    }),
    guns: withSpecs(sprinklers, named(/пістолет-розпилювач/i)),
  };
}

export function meta({ matches }: Route.MetaArgs) {
  return calcMeta(GARDEN_TEXT, "/calculators/garden", matches[0]?.loaderData as RootData | undefined);
}

const START = GARDEN_TEMPLATES[0];

export default function Garden({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = GARDEN_TEXT[lang];
  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [input, setInput] = useState<GardenInput>(START.input);
  const set = (change: Partial<GardenInput>) => {
    setTemplateId(null);
    setInput((i) => ({ ...i, ...change }));
  };
  const setArea = (id: string, value: number) => {
    const areas = { ...input.areas };
    if (value > 0) areas[id] = value;
    else delete areas[id];
    set({ areas });
  };
  const r = useMemo(() => calculateGarden(input, CROPS), [input]);
  const ok = r.dripLitres + r.lawnLitres > 0;
  const chosen = Object.keys(CROPS).filter((id) => (input.areas[id] ?? 0) > 0);
  const free = Object.keys(CROPS).filter((id) => !chosen.includes(id));
  const total = r.dripLitres + r.lawnLitres;
  const short = ok ? fill(tx.need, { l: total, m: r.tubeTotal }) : tx.nothing;

  // комплект: трубка с нужным шагом (или ближайшим), краны, капельницы, дождеватели, шланг
  const d = loaderData;
  const kit = [
    ...Object.entries(r.tube).map(([step, metres]) => {
      const tube = cheapest(d.tubes, (t) => t.step === Number(step)) ?? cheapest(d.tubes, (t) => Math.abs(t.step - Number(step)) <= 5);
      return tube && { label: fill(tx.kitTube, { step: tube.step }), product: tube.product, quantity: metres, unit: tx.metre };
    }),
    r.lines > 0 && cheapest(d.starters, () => true) && { label: tx.kitStart, product: cheapest(d.starters, () => true)!.product, quantity: r.lines, unit: tx.pcs },
    r.treeDrippers > 0 && cheapest(d.treeDrippers, () => true) && { label: tx.kitTree, product: cheapest(d.treeDrippers, () => true)!.product, quantity: r.treeDrippers, unit: tx.pcs },
    r.sprinklers > 0 && cheapest(r.impulse ? d.impulse : d.rotary, () => true) && {
      label: tx.kitSprinkler, product: cheapest(r.impulse ? d.impulse : d.rotary, () => true)!.product, quantity: r.sprinklers, unit: tx.pcs,
    },
  ];
  // шланг: ¾" для дождевателей и длинных, ½" — остальное
  const inch = r.sprinklers > 0 || r.hose > 30 ? "3/4" : "1/2";
  const hose = r.hose > 0 ? (cheapest(d.hoses, (h) => h.inch === inch && h.length >= r.hose) ?? cheapest(d.hoses, (h) => h.length >= r.hose)) : undefined;
  const connector = hose ? cheapest(d.connectors, (c) => c.inch === hose.inch) : undefined;
  const gun = hose ? cheapest(d.guns, () => true) : undefined;
  const items = [
    ...kit,
    hose && { label: tx.kitHose, product: hose.product, quantity: 1, unit: tx.pcs },
    connector && { label: tx.kitConnector, product: connector.product, quantity: 2 + r.sprinklers, unit: tx.pcs },
    gun && { label: tx.kitGun, product: gun.product, quantity: 1, unit: tx.pcs },
  ].filter((x) => !!x);
  const missing = Object.keys(r.tube).length > 0 && !items.some((i) => i.label.startsWith(tx.kitTube.split("{")[0]));

  const comment = [
    `${tx.title} (${lang})`,
    `${SOURCES.find((s) => s.value === input.source)?.label[lang]}; ${tx.distance} ${input.distance} м; ${tx.bedLength} ${input.bedLength} м`,
    chosen.map((id) => `${CROPS[id].name[lang]} ${input.areas[id]} ${CROPS[id].unit === "pcs" ? tx.pcs : tx.m2}`).join(", "),
    `${short}; ${tx.lines} ${r.lines}; ${tx.trees} ${r.treeDrippers}; ${tx.sprinklers} ${r.sprinklers}; ${tx.barrel} ${r.barrel} л`,
  ].join("\n");

  return (
    <CalcShell
      tx={tx}
      templates={GARDEN_TEMPLATES.map((t) => ({ id: t.id, name: t.name[lang] }))}
      active={templateId}
      onTemplate={(id) => {
        const tpl = GARDEN_TEMPLATES.find((t) => t.id === id)!;
        setTemplateId(id);
        setInput(tpl.input);
      }}
      answer={short}
      answerLabel={tx.mobileBar}
    >
      <CalcBoard
        label={tx.board}
        scene={<PlotScene input={input} r={r} label={short} />}
        controls={
          <>
            <div className="sm:col-span-2">
              <Choice label={tx.source} value={input.source} onChange={(source) => set({ source })}
                options={SOURCES.map((s) => ({ value: s.value, label: s.label[lang] }))} />
            </div>
            {input.source !== "barrel" && (
              <Slider label={tx.distance} unit="м" value={input.distance} min={1} max={100} accent={GREEN} onChange={(distance) => set({ distance })} />
            )}
            <Slider label={tx.bedLength} unit="м" hint={tx.bedHint} value={input.bedLength} min={2} max={50} accent={GREEN} onChange={(bedLength) => set({ bedLength })} />
            <fieldset className="min-w-0 space-y-3 sm:col-span-2">
              <legend className="text-sm text-muted">{tx.crops}</legend>
              <p className="text-xs text-muted">{tx.cropsHint}</p>
              {chosen.map((id) => {
                const c = CROPS[id];
                return (
                  <div key={id} className="flex items-end gap-2">
                    <div className="min-w-0 flex-1">
                      <Slider label={`${c.icon} ${c.name[lang]}`} unit={c.unit === "pcs" ? tx.pcs : tx.m2} value={input.areas[id]}
                        min={c.unit === "pcs" ? 1 : 1} max={c.max} step={c.unit === "pcs" ? 1 : c.max > 300 ? 10 : 1} accent={GREEN}
                        onChange={(v) => setArea(id, v)} />
                    </div>
                    <button type="button" onClick={() => setArea(id, 0)} title={tx.less}
                      className="mb-1 grid size-8 shrink-0 place-items-center rounded-full border border-line text-muted hover:border-ink hover:text-ink">
                      <X className="size-4" aria-hidden />
                      <span className="sr-only">{c.name[lang]}</span>
                    </button>
                  </div>
                );
              })}
              {free.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {free.map((id) => (
                    <button key={id} type="button" onClick={() => setArea(id, CROPS[id].unit === "pcs" ? 3 : 10)}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-sm hover:border-ink">
                      <Plus className="size-3.5" aria-hidden /> {CROPS[id].icon} {CROPS[id].name[lang]}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
          </>
        }
        answer={
          ok ? (
            <>
              <Answer label={tx.needWater} value={total} unit={tx.perDay}>
                {r.tubeTotal > 0 && <p className="text-base font-semibold text-white">{tx.tube}: {fill(tx.tubeValue, { m: r.tubeTotal })}</p>}
                {r.flow > 0 && (
                  <p>
                    {tx.time}: {r.zones > 1 ? fill(tx.timeZones, { z: r.zones, min: r.minutes }) : fill(tx.timeValue, { min: r.minutes })}
                  </p>
                )}
                {r.sprinklers > 0 && <p>{fill(tx.lawnTime, { min: lawnMinutes(r) })}</p>}
              </Answer>
              <dl className="grid grid-cols-2 gap-3">
                {r.lines > 0 && <Tile label={tx.lines} value={fill(tx.linesValue, { n: r.lines })} />}
                {r.emitters > 0 && <Tile label={tx.emitters} value={fill(tx.emittersValue, { n: r.emitters })} />}
                {r.treeDrippers > 0 && <Tile label={tx.trees} value={fill(tx.treesValue, { n: r.treeDrippers })} />}
                {r.sprinklers > 0 && <Tile label={tx.sprinklers} value={fill(tx.sprinklersValue, { n: r.sprinklers, kind: r.impulse ? tx.impulse : tx.rotary })} />}
                {r.header > 0 && <Tile label={tx.header} value={fill(tx.headerValue, { m: r.header })} />}
                {input.source === "barrel" && <Tile label={tx.barrel} value={fill(tx.barrelValue, { l: r.barrel })} />}
                {r.flow > 0 && <Tile label={tx.flow} value={fill(tx.flowValue, { l: r.flow })} />}
              </dl>
              <div className="space-y-2">
                {r.zones > 1 && <Warn text={fill(tx.zonesWarn, { cap: CAPACITY[input.source], flow: r.flow })} />}
                {r.flow > 0 && <Warn text={input.source === "barrel" ? tx.barrelWarn : input.source === "pump" ? tx.pumpWarn : tx.mainsWarn} />}
                {r.flow > 0 && <Warn text={tx.filterWarn} />}
              </div>
            </>
          ) : (
            <p className="rounded-[var(--radius-card)] border border-dashed border-line p-5">{short}</p>
          )
        }
      />

      {chosen.length > 0 && (
        <section className="mt-6 rounded-[var(--radius-card)] border border-line bg-white p-5" aria-labelledby="crop-notes">
          <h2 id="crop-notes" className="mb-3 font-semibold">
            {tx.notesTitle}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {chosen.map((id) => (
              <li key={id} className="flex gap-3 text-sm">
                <span className="text-2xl leading-none" aria-hidden>
                  {CROPS[id].icon}
                </span>
                <span>
                  <span className="font-medium">{CROPS[id].name[lang]}.</span> {CROPS[id].note[lang]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {ok && (
        <KitList
          title={tx.kitTitle}
          text={missing ? tx.kitNone : tx.kitText}
          items={items}
          total={tx.kitTotal}
          links={[
            { to: "/catalog?category=krapelnyi-polyv", label: tx.linkDrip },
            { to: "/catalog?category=shlanhy-dlia-polyvu", label: tx.linkHose },
            { to: "/catalog?category=zroshuvachi-pistolety", label: tx.linkSprinkler },
          ]}
        />
      )}
      {ok && input.source === "pump" && (
        <p className="mt-4 text-sm text-muted">
          <Link to="/calculators/pump" className="font-medium text-brand-700 hover:underline">
            {tx.linkPump}
          </Link>
        </p>
      )}
      {ok && <LeadBox tx={tx} comment={comment} accent="#86efac" />}
    </CalcShell>
  );
}

const COLORS: Record<string, string> = {
  tomato: "#dc2626", cucumber: "#16a34a", pepper: "#ea580c", potato: "#a16207", cabbage: "#65a30d", strawberry: "#e11d48",
  greens: "#f59e0b", squash: "#d97706", berries: "#7c3aed",
};

/** Город зверху: джерело, шланг, магістраль уздовж торців грядок, лінії трубки по культурах, дерева й газон */
function PlotScene({ input, r, label }: { input: GardenInput; r: GardenResult; label: string }) {
  const W = 640;
  const H = 340;
  const plotX = 150;
  const plotW = W - plotX - 16;
  const beds = Object.entries(input.areas).filter(([id, v]) => v > 0 && CROPS[id]?.method === "drip");
  const trees = input.areas.trees ?? 0;
  const lawn = input.areas.lawn ?? 0;
  // высота полосы культуры — пропорционально числу её линий; деревья и газон — справа внизу
  const linesOf = (id: string) => Math.max(1, Math.ceil((input.areas[id] ?? 0) / Math.max(1, input.bedLength) / CROPS[id].row));
  const allLines = beds.reduce((s, [id]) => s + linesOf(id), 0);
  const bandTop = 30;
  const bandH = lawn || trees ? 190 : 280;
  const per = allLines ? Math.min(26, bandH / allLines) : 0;
  const headerX = plotX + 18;
  let y = bandTop;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={label}>
      <rect width={W} height={H} fill="#f0fdf4" />
      <rect x={plotX} y={14} width={plotW} height={H - 28} rx={14} fill="#d9c7a7" />

      {/* джерело води */}
      <g>
        {input.source === "barrel" ? (
          <>
            <rect x={34} y={120} width={56} height={70} rx={10} fill="#0369a1" />
            <rect x={30} y={190} width={64} height={10} fill="#78716c" />
          </>
        ) : input.source === "pump" ? (
          <>
            <circle cx={62} cy={160} r={30} fill="#e7e5e4" stroke="#78716c" strokeWidth={4} />
            <circle cx={62} cy={160} r={18} fill="#38bdf8" />
            <rect x={50} y={110} width={24} height={20} rx={5} fill="#1e293b" />
          </>
        ) : (
          <>
            <rect x={56} y={120} width={12} height={70} fill="#64748b" />
            <rect x={50} y={140} width={34} height={12} rx={4} fill="#1e293b" />
          </>
        )}
        <text x={62} y={226} textAnchor="middle" className="text-[15px] font-semibold" fill="#334155">
          {input.source === "barrel" ? `${r.barrel} л` : `${input.distance} м`}
        </text>
      </g>
      {/* шланг до городу и магистраль */}
      <path d={`M90 150 C 120 150, 120 ${bandTop + 10}, ${headerX} ${bandTop + 10}`} stroke="#16a34a" strokeWidth={6} fill="none" />
      {allLines > 0 && <path d={`M${headerX} ${bandTop + 6} V${bandTop + allLines * per}`} stroke="#1e293b" strokeWidth={6} strokeLinecap="round" />}

      {beds.map(([id]) => {
        const n = linesOf(id);
        const top = y;
        y += n * per;
        const shown = Math.min(n, Math.max(1, Math.floor((n * per) / 6)));
        return (
          <g key={id}>
            <rect x={headerX + 8} y={top + 1} width={plotW - 44} height={n * per - 2} rx={6} fill={COLORS[id] ?? GREEN} opacity={0.16} />
            {Array.from({ length: shown }, (_, k) => {
              const ly = top + ((k + 0.5) * n * per) / shown;
              return (
                <g key={k}>
                  <path d={`M${headerX} ${ly} H${plotX + plotW - 30}`} stroke="#1e293b" strokeWidth={2} />
                  <path d={`M${headerX + 20} ${ly} H${plotX + plotW - 34}`} stroke={COLORS[id] ?? GREEN} strokeWidth={4} strokeDasharray="2 10" strokeLinecap="round" />
                </g>
              );
            })}
            <text x={plotX + plotW - 36} y={top + (n * per) / 2 + 6} textAnchor="end" className="text-[16px] font-bold" fill="#1c1917">
              {CROPS[id].icon} {n}
            </text>
          </g>
        );
      })}

      {/* газон с кругами дождевателей и деревья с капельницами */}
      {lawn > 0 && (
        <g>
          <rect x={plotX + 14} y={H - 120} width={plotW * 0.55} height={96} rx={10} fill="#86efac" />
          {Array.from({ length: Math.min(r.sprinklers, 6) }, (_, k) => {
            const cx = plotX + 50 + k * ((plotW * 0.55 - 60) / Math.max(1, Math.min(r.sprinklers, 6) - 1 || 1));
            return (
              <g key={k}>
                <circle cx={cx} cy={H - 72} r={34} fill="#38bdf8" opacity={0.25} />
                <circle cx={cx} cy={H - 72} r={5} fill="#0369a1" />
              </g>
            );
          })}
          <text x={plotX + 26} y={H - 102} className="text-[14px] font-semibold" fill="#14532d">
            🌱 {lawn} м²
          </text>
        </g>
      )}
      {trees > 0 && (
        <g>
          {Array.from({ length: Math.min(trees, 8) }, (_, k) => {
            const cx = plotX + plotW * (lawn ? 0.64 : 0.1) + (k % 4) * 46;
            const cy = H - 92 + Math.floor(k / 4) * 44;
            return (
              <g key={k}>
                <circle cx={cx} cy={cy} r={18} fill="#15803d" />
                <circle cx={cx - 10} cy={cy + 14} r={3.5} fill="#38bdf8" />
                <circle cx={cx + 10} cy={cy + 14} r={3.5} fill="#38bdf8" />
              </g>
            );
          })}
          <text x={plotX + plotW - 22} y={H - 30} textAnchor="end" className="text-[14px] font-semibold" fill="#14532d">
            🌳 {trees}
          </text>
        </g>
      )}
    </svg>
  );
}
