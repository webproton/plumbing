import { Flame, TreePine, TriangleAlert, Zap } from "lucide-react";
import { useMemo, useState } from "react";

import { CallbackForm } from "~/components/CallbackForm";
import { Choice, Slider } from "~/components/calc/Slider";
import { ProductCard } from "~/components/ProductCard";
import { Select } from "~/components/ui";
import { DEFAULT_LANG, localizePath, type Lang } from "~/i18n";
import { Link, useLang } from "~/i18n/react";
import {
  calculate,
  heatLossKW,
  litresFromName,
  powerFromName,
  pumpHeadFromName,
  type Fuel,
  type HeatingResult,
  type HotWater,
  type House,
} from "~/lib/calc/heating";
import { CITIES, FUELS, HEAT_TEMPLATES, HEAT_TEXT, HOT_WATER, INSULATION, PLACEMENTS } from "~/lib/calc/heating.content";
import { fill } from "~/lib/calc/backupPower.content";
import { apiContext } from "~/lib/context.server";
import { breadcrumbJsonLd } from "~/lib/seo";
import type { ProductListItem, SearchPage } from "~/lib/types";
import type { RootData } from "~/root";

import type { Route } from "./+types/heating";

const WARM = "#ea580c";
const HOT = "#dc2626";
const COLD = "#60a5fa";
const FOAM = "#fcd34d";

const BOILER_CATEGORIES: Record<Fuel, string> = {
  gas: "kotly-gazovi",
  electric: "kotly-elektrychni",
  solid: "kotly-tverdopalyvni",
};

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const list = (query: Record<string, string>) =>
    api
      .get<SearchPage<ProductListItem>>("/products/", { query: { ...query, page_size: 60 } })
      .then((p) => p.results)
      .catch(() => [] as ProductListItem[]);
  const [gas, electric, solid, tanks, pumps] = await Promise.all([
    list({ category: BOILER_CATEGORIES.gas }),
    list({ category: BOILER_CATEGORIES.electric }),
    list({ category: BOILER_CATEGORIES.solid }),
    list({ category: "rozshyriuvalni-baky" }),
    list({ search: "насос циркуляційний" }),
  ]);
  const boilers = (items: ProductListItem[]) => items.filter((p) => /котел|котёл/i.test(p.name) && powerFromName(p.name));
  return {
    boilers: { gas: boilers(gas), electric: boilers(electric), solid: boilers(solid) } as Record<Fuel, ProductListItem[]>,
    tanks: tanks.filter((p) => /бак/i.test(p.name) && !/кріплен|комплект|крепл/i.test(p.name) && litresFromName(p.name)),
    pumps: pumps.filter((p) => /^насос/i.test(p.name) && pumpHeadFromName(p.name)),
  };
}

export function meta({ matches }: Route.MetaArgs) {
  const root = matches[0]?.loaderData as RootData | undefined;
  const lang = (root?.lang as Lang) ?? DEFAULT_LANG;
  const tx = HEAT_TEXT[lang];
  const origin = root?.publicUrl ?? "";
  return [
    { title: `${tx.metaTitle} — ${root?.siteName ?? ""}` },
    { name: "description", content: tx.metaDescription },
    { property: "og:title", content: tx.metaTitle },
    { property: "og:description", content: tx.metaDescription },
    { property: "og:type", content: "website" },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: tx.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      },
    },
    {
      "script:ld+json": breadcrumbJsonLd([
        { name: tx.crumb, url: `${origin}${localizePath(lang, "/calculators")}` },
        { name: tx.title, url: `${origin}${localizePath(lang, "/calculators/heating")}` },
      ]),
    },
  ];
}

const START = HEAT_TEMPLATES[3];

export default function Heating({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = HEAT_TEXT[lang];
  const num = (n: number, digits = 0) =>
    new Intl.NumberFormat(lang === "ru" ? "ru-UA" : "uk-UA", { maximumFractionDigits: digits }).format(n);

  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [cityId, setCityId] = useState("dnipro");
  const [house, setHouse] = useState<House>({ ...START.house, outdoor: -23, indoor: 20, dhwFlow: 10 });
  const set = (change: Partial<House>) => {
    setTemplateId(null);
    setHouse((h) => ({ ...h, ...change }));
  };
  const r = useMemo(() => calculate(house), [house]);
  const byInsulation = useMemo(() => INSULATION.map((i) => ({ ...i, r: calculate({ ...house, q: i.q }) })), [house]);

  const unit = house.fuel === "gas" ? tx.m3 : tx.kWh;
  const seasonValue = (x: HeatingResult) => (house.fuel === "gas" ? x.seasonGasM3 : x.seasonKWh);
  const best = byInsulation[0];
  const saving = seasonValue(r) - seasonValue(best.r);

  const kit = pickKit(loaderData, house, r);
  const builtInTank = house.fuel === "gas" && house.hotWater === "combi";

  const comment = [
    `${tx.title} (${lang})`,
    `${num(house.area)} м², ${num(house.height, 1)} м, q ${house.q}, ${PLACEMENTS.find((p) => p.value === house.placement)?.label[lang] ?? ""}`,
    `${CITIES.find((c) => c.id === cityId)?.name[lang] ?? ""} ${house.outdoor} °C → ${house.indoor} °C; ${FUELS.find((f) => f.value === house.fuel)?.label[lang]}; ${HOT_WATER.find((h) => h.value === house.hotWater)?.label[lang]}`,
    `${tx.heatLoss}: ${num(r.heatKW, 1)} ${tx.kw}; ${fill(tx.title1, { kw: r.boilerKW })}; ${tx.tank} ${r.tankLitres} л; ${tx.pump} ${r.pumpHead} м`,
  ].join("\n");

  return (
    <div className="pb-20 lg:pb-0">
      <nav className="mb-3 text-sm text-muted" aria-label={tx.crumb}>
        <Link to="/calculators" className="hover:text-ink">
          {tx.crumb}
        </Link>
      </nav>
      <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">{tx.title}</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">{tx.lead}</p>

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label={tx.templates}>
        {HEAT_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            aria-pressed={templateId === tpl.id}
            onClick={() => {
              setTemplateId(tpl.id);
              setHouse((h) => ({ ...h, ...tpl.house }));
            }}
            className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
          >
            {tpl.name[lang]}
          </button>
        ))}
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-white" aria-label={tx.house}>
          <HouseScene house={house} r={r} tx={tx} num={num} />
          <div className="grid gap-x-8 gap-y-5 border-t border-line p-5 sm:grid-cols-2">
            <Slider label={tx.area} unit="м²" value={house.area} min={20} max={400} step={5} onChange={(area) => set({ area })} />
            <Slider label={tx.height} unit="м" value={house.height} min={2.2} max={4} step={0.1} onChange={(height) => set({ height })} />
            <div>
              <Slider
                label={tx.outdoor}
                value={house.outdoor}
                min={-32}
                max={-10}
                accent={COLD}
                onChange={(outdoor) => {
                  setHouse((h) => ({ ...h, outdoor }));
                  setCityId("");
                }}
                format={(n) => (n > 0 ? `+${n}` : String(n)).replace("-", "−")}
                unit="°C"
              />
              <Select
                aria-label={tx.city}
                value={cityId}
                className="mt-1"
                onChange={(e) => {
                  const city = CITIES.find((c) => c.id === e.target.value);
                  setCityId(e.target.value);
                  if (city) setHouse((h) => ({ ...h, outdoor: city.t }));
                }}
              >
                <option value="">{tx.city}</option>
                {CITIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name[lang]} ({String(c.t).replace("-", "−")} °C)
                  </option>
                ))}
              </Select>
              <p className="mt-1 text-xs text-muted">{tx.cityHint}</p>
            </div>
            <Slider label={tx.indoor} unit="°C" value={house.indoor} min={16} max={25} onChange={(indoor) => setHouse((h) => ({ ...h, indoor }))} />
            <div className="sm:col-span-2">
              <Choice
                label={tx.insulation}
                value={house.q}
                onChange={(q) => set({ q })}
                options={INSULATION.map((i) => ({ value: i.q, label: i.label[lang], title: i.hint[lang], icon: <WallIcon q={i.q} /> }))}
              />
            </div>
            <div className="sm:col-span-2">
              <Choice
                label={tx.placement}
                value={house.placement}
                onChange={(placement) => set({ placement })}
                options={PLACEMENTS.map((p) => ({ value: p.value, label: p.label[lang], icon: <PlacementIcon value={p.value} /> }))}
              />
            </div>
            <Choice
              label={tx.fuel}
              value={house.fuel}
              onChange={(fuel) => set({ fuel })}
              options={FUELS.map((f) => ({ value: f.value, label: f.label[lang], icon: <FuelIcon fuel={f.value} /> }))}
            />
            <div className="space-y-3">
              <Choice
                label={tx.hotWater}
                value={house.hotWater}
                onChange={(hotWater: HotWater) => set({ hotWater })}
                options={HOT_WATER.map((h) => ({ value: h.value, label: h.label[lang] }))}
              />
              {house.hotWater === "combi" && (
                <Slider label={tx.dhwFlow} hint={tx.dhwFlowHint} value={house.dhwFlow} min={6} max={20} onChange={(dhwFlow) => set({ dhwFlow })} />
              )}
            </div>
          </div>
        </section>

        <aside id="answer" className="scroll-mt-20 space-y-4 lg:sticky lg:top-20" aria-live="polite">
          <div className="rounded-[var(--radius-card)] bg-ink p-5 text-white">
            {r.boilerKW > 0 ? (
              <>
                <p className="text-sm text-white/70">{tx.heating}</p>
                <p className="text-5xl font-bold tracking-tight tabular-nums">
                  {r.boilerKW}
                  <span className="ml-2 text-2xl font-semibold">{tx.kw}</span>
                </p>
                <p className="mt-3 text-sm text-white/80">
                  {fill(tx.sub1, { t: String(house.outdoor).replace("-", "−"), heat: num(r.heatKW, 1), w: r.wPerM2 })}
                </p>
                {r.boilerBy === "dhw" && (
                  <p className="mt-2 text-sm text-[#fdba74]">{fill(tx.subDhw, { flow: house.dhwFlow, dhw: num(r.dhwKW, 1) })}</p>
                )}
                {house.hotWater === "indirect" && <p className="mt-2 text-sm text-white/80">{tx.subIndirect}</p>}
              </>
            ) : (
              <p>{tx.nothing}</p>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3">
            <Tile label={tx.heatLoss} value={`${num(r.heatKW, 1)}\u00a0${tx.kw}`} />
            <Tile label={tx.perM2} value={`${r.wPerM2}\u00a0Вт`} />
            <Tile label={tx.pump} value={fill(tx.pumpValue, { flow: num(r.pumpFlow, 2), head: r.pumpHead })} />
            <Tile label={tx.tank} value={fill(tx.tankValue, { l: r.tankLitres })} />
          </dl>
          {builtInTank && r.tankLitres > 0 && (
            <p className="text-sm text-muted">
              {fill(tx.tankBuiltIn, { sys: r.systemLitres, enough: r.tankLitres <= 8 ? tx.tankEnough : tx.tankMore })}
            </p>
          )}

          <div className="rounded-[var(--radius-card)] border border-line bg-white p-4">
            <p className="text-sm text-muted">{house.fuel === "gas" ? tx.gas : tx.season}</p>
            <p className="text-2xl font-bold tabular-nums">
              {num(seasonValue(r))}
              <span className="ml-1 text-base font-normal text-muted">{unit}</span>
            </p>
            <ul className="mt-3 space-y-1.5">
              {byInsulation.map((i) => {
                const max = Math.max(1, ...byInsulation.map((x) => seasonValue(x.r)));
                const current = i.q === house.q;
                return (
                  <li key={i.q}>
                    <button type="button" onClick={() => set({ q: i.q })} className="group block w-full text-left">
                      <span className={`flex justify-between text-xs ${current ? "font-semibold text-ink" : "text-muted"}`}>
                        <span>{i.label[lang]}</span>
                        <span className="tabular-nums">{num(seasonValue(i.r))}</span>
                      </span>
                      <span className="mt-0.5 block h-2 rounded-full bg-surface">
                        <span
                          className="block h-2 rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                          style={{ width: `${(seasonValue(i.r) / max) * 100}%`, background: current ? WARM : "#d6d3d1" }}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {saving > 0 && (
              <p className="mt-3 text-sm">
                {lang === "ru" ? "Современное утепление сэкономило бы" : "Сучасне утеплення заощадило б"}{" "}
                <strong className="tabular-nums">
                  {num(saving)} {unit}
                </strong>{" "}
                {lang === "ru" ? "за сезон" : "за сезон"} ({Math.round((saving / Math.max(1, seasonValue(r))) * 100)}%).
              </p>
            )}
          </div>

          {house.fuel === "electric" && r.boilerKW > 9 && <Warn text={tx.electric} />}
          {house.fuel === "solid" && <Warn text={tx.solid} />}
        </aside>
      </div>

      <section className="mt-6 rounded-[var(--radius-card)] border border-line bg-white p-5" aria-labelledby="curve">
        <h2 id="curve" className="mb-3 font-semibold">
          {tx.chartTitle}
        </h2>
        <FrostChart house={house} r={r} tx={tx} />
      </section>

      {r.boilerKW > 0 && (
        <section className="mt-10" aria-labelledby="kit">
          <h2 id="kit" className="text-xl font-semibold">
            {tx.kitTitle}
          </h2>
          <p className="mt-1 mb-4 text-muted">{tx.kitText}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kit.boiler ? (
              <KitSlot label={tx.kitBoiler}>
                <ProductCard product={kit.boiler} />
              </KitSlot>
            ) : (
              <KitSlot label={tx.kitBoiler}>
                <p className="rounded-[var(--radius-card)] border border-dashed border-line p-4 text-sm text-muted">{tx.kitNone}</p>
              </KitSlot>
            )}
            {kit.pump && (
              <KitSlot label={tx.kitPump}>
                <ProductCard product={kit.pump} />
              </KitSlot>
            )}
            {kit.tank && (
              <KitSlot label={tx.kitTank}>
                <ProductCard product={kit.tank} />
              </KitSlot>
            )}
            <div className="rounded-[var(--radius-card)] bg-ink p-5 text-white sm:col-span-2 lg:col-span-1">
              <h3 className="font-semibold text-[#fdba74]">{tx.leadTitle}</h3>
              <p className="mt-2 mb-4 text-sm text-white/80">{tx.leadText}</p>
              <div className="[&_.text-success]:text-[#fdba74] [&_.text-danger]:text-[#ffb4a8] [&_form]:flex-col [&_input]:text-ink">
                <CallbackForm comment={comment} submitLabel={tx.leadButton} thanks={tx.leadThanks} />
              </div>
            </div>
          </div>
        </section>
      )}

      {r.boilerKW > 0 && (
        <a
          href="#answer"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-white/95 px-4 py-3 backdrop-blur lg:hidden"
        >
          <span className="truncate font-semibold tabular-nums">
            {fill(tx.title1, { kw: r.boilerKW })}, {num(seasonValue(r))} {unit}
          </span>
          <span className="shrink-0 text-sm font-medium" style={{ color: WARM }}>
            {tx.heatLoss}
          </span>
        </a>
      )}

      <div className="mt-14 grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="how" className="max-w-prose">
          <h2 id="how" className="mb-4 text-xl font-semibold">
            {tx.methodTitle}
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            {tx.method.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted">{tx.disclaimer}</p>
        </section>
        <section aria-labelledby="faq" className="max-w-prose">
          <h2 id="faq" className="mb-4 text-xl font-semibold">
            {tx.faqTitle}
          </h2>
          <div className="divide-y divide-line border-y border-line">
            {tx.faq.map(([q, a]) => (
              <details key={q} className="py-3">
                <summary className="cursor-pointer font-medium marker:text-muted">{q}</summary>
                <p className="mt-2 text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

type Tx = (typeof HEAT_TEXT)["uk"];

/** Котёл нужной мощности (двухконтурный, если вода от котла), насос по напору, бак по объёму — самые маленькие подходящие */
function pickKit(data: Route.ComponentProps["loaderData"], house: House, r: HeatingResult) {
  const cheapest = <T extends ProductListItem>(items: T[], size: (p: T) => number) =>
    [...items].sort((a, b) => size(a) - size(b) || Number(a.price ?? 0) - Number(b.price ?? 0))[0];
  const combi = (p: ProductListItem) => /двоконтур|двухконтур/i.test(p.name);
  const fit = data.boilers[house.fuel].filter((p) => (powerFromName(p.name) ?? 0) >= r.boilerKW);
  // вода от котла — только двухконтурный; бойлер косвенного нагрева — только одноконтурный; без воды — любой
  const single = fit.filter((p) => !combi(p));
  const boilers = house.hotWater === "combi" ? fit.filter(combi) : house.hotWater === "indirect" || single.length ? single : fit;
  const boiler = boilers.length ? cheapest(boilers, (p) => powerFromName(p.name) ?? 0) : undefined;
  const pumps = data.pumps.filter((p) => (pumpHeadFromName(p.name) ?? 0) >= r.pumpHead);
  const pump = pumps.length ? cheapest(pumps, (p) => pumpHeadFromName(p.name) ?? 0) : undefined;
  const needTank = !(house.fuel === "gas" && house.hotWater === "combi" && r.tankLitres <= 8);
  const tanks = data.tanks.filter((p) => (litresFromName(p.name) ?? 0) >= r.tankLitres);
  const tank = needTank && tanks.length ? cheapest(tanks, (p) => litresFromName(p.name) ?? 0) : undefined;
  return { boiler, pump, tank };
}

function KitSlot({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-muted">{label}</p>
      {children}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Warn({ text }: { text: string }) {
  return (
    <p className="flex gap-2 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <span>{text}</span>
    </p>
  );
}

/** Куда уходит тепло: орієнтовний розподіл тепловтрат неутепленого будинку */
const SHARES = { roof: 0.25, walls: 0.35, windows: 0.25, floor: 0.15 };

/** Дом в разрезе: стрелки тепла толщиной по потерям, утеплитель, соседи у квартиры, мороз и снег снаружи */
function HouseScene({ house, r, tx, num }: { house: House; r: HeatingResult; tx: Tx; num: (n: number, d?: number) => string }) {
  const W = 640;
  const H = 330;
  const ground = 285;
  const flat = house.placement < 1;
  const middle = house.placement <= 0.6;
  const w = Math.min(380, Math.max(220, 200 + house.area * 0.9));
  const wallH = Math.min(150, Math.max(105, 105 + (house.height - 2.2) * 30));
  const x0 = W / 2 - w / 2;
  const x1 = x0 + w;
  const top = ground - wallH;
  const foam = house.q <= 0.4 ? 9 : house.q <= 0.6 ? 5 : 0;
  const loss = r.heatKW;
  const part = {
    roof: flat ? (middle ? 0 : loss * 0.3) : loss * SHARES.roof,
    left: flat ? 0 : (loss * SHARES.walls) / 2,
    right: flat ? loss * (middle ? 0.55 : 0.4) : (loss * SHARES.walls) / 2,
    window: flat ? loss * (middle ? 0.45 : 0.3) : loss * SHARES.windows,
    floor: flat ? 0 : loss * SHARES.floor,
  };
  const width = (kw: number) => Math.min(18, Math.max(3, kw * 2.4));
  const frost = Math.min(14, Math.max(0, Math.round((-house.outdoor - 6) / 1.6)));
  const flakes = Array.from({ length: frost }, (_, i) => ({ x: 20 + ((i * 97) % 600), y: 18 + ((i * 53) % 110) }));
  const label = (kw: number) => `${num(kw, 1)} ${tx.kw}`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${tx.heatLoss}: ${label(loss)}`}>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#dbeafe" />
          <stop offset="1" stopColor="#f8fafc" />
        </linearGradient>
        <marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
          <path d="M0 0 10 5 0 10z" fill={HOT} />
        </marker>
      </defs>
      <rect width={W} height={ground} fill="url(#sky)" />
      <rect y={ground} width={W} height={H - ground} fill="#e7e5e4" />
      {flakes.map((f, i) => (
        <circle key={i} cx={f.x} cy={f.y} r={2.2} fill="#fff" stroke="#bfdbfe" />
      ))}
      {/* термометр снаружи */}
      <g transform={`translate(${W - 58} 40)`}>
        <rect x={-6} y={0} width={12} height={70} rx={6} fill="#fff" stroke={COLD} strokeWidth={2} />
        <circle cx={0} cy={78} r={10} fill={COLD} />
        <rect x={-3} y={30} width={6} height={44} fill={COLD} />
        <text x={0} y={114} textAnchor="middle" className="text-[18px] font-semibold" fill="#1d4ed8">
          {String(house.outdoor).replace("-", "−")} °C
        </text>
      </g>

      {/* соседи у квартиры */}
      {flat && (
        <g fill="#e5e7eb" stroke="#d1d5db">
          <rect x={x0 - 120} y={top - 70} width={110} height={wallH + 70} />
          <rect x={x0 - 6} y={ground} width={w + 12} height={H - ground} />
          {middle && <rect x={x0 - 6} y={top - 70} width={w + 12} height={64} />}
        </g>
      )}

      {/* стены, утеплитель, крыша */}
      {foam > 0 && <rect x={x0 - 6 - foam} y={top - foam} width={w + 12 + foam * 2} height={wallH + foam} fill={FOAM} />}
      <rect x={x0 - 6} y={top - 6} width={w + 12} height={wallH + 6} fill="#a8a29e" />
      <rect x={x0} y={top} width={w} height={wallH} fill="#fff7ed" />
      {!flat && (
        <path d={`M${x0 - 22} ${top - 4} L${W / 2} ${top - 78} L${x1 + 22} ${top - 4}Z`} fill="#78716c" stroke={foam ? FOAM : "none"} strokeWidth={foam} />
      )}
      {/* окно справа */}
      <rect x={x1 - 70} y={top + 28} width={44} height={50} fill="#bfdbfe" stroke="#a8a29e" strokeWidth={4} />
      {/* котёл и радиатор внутри */}
      <g transform={`translate(${x0 + 22} ${top + 26})`}>
        <rect width={54} height={74} rx={6} fill="#fff" stroke="#57534e" strokeWidth={2} />
        <path d="M27 20c6 8 9 13 9 18a9 9 0 0 1-18 0c0-5 3-10 9-18z" fill={WARM} />
        <text x={27} y={66} textAnchor="middle" className="text-[13px] font-bold" fill="#1c1917">
          {r.boilerKW} {tx.kw}
        </text>
      </g>
      <g transform={`translate(${W / 2 - 30} ${ground - 46})`} fill={WARM} opacity={0.85}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} x={i * 11} y={0} width={8} height={34} rx={2} />
        ))}
      </g>
      <text x={W / 2 + 10} y={top + 44} textAnchor="middle" className="text-[28px] font-bold" fill={WARM}>
        {house.indoor} °C
      </text>

      {/* стрелки потерь тепла */}
      <g stroke={HOT} strokeLinecap="round" fill="none" markerEnd="url(#arrow)">
        {part.roof > 0 && <line x1={W / 2} y1={top - (flat ? 4 : 46)} x2={W / 2} y2={top - (flat ? 44 : 100)} strokeWidth={width(part.roof)} />}
        {part.left > 0 && <line x1={x0 - 14} y1={top + wallH / 2 + 20} x2={x0 - 64} y2={top + wallH / 2 + 20} strokeWidth={width(part.left)} />}
        {part.right > 0 && <line x1={x1 + 14} y1={top + wallH - 30} x2={x1 + 64} y2={top + wallH - 30} strokeWidth={width(part.right)} />}
        {part.window > 0 && <line x1={x1 - 6} y1={top + 53} x2={x1 + 56} y2={top + 53} strokeWidth={width(part.window)} />}
        {part.floor > 0 && <line x1={W / 2 + 70} y1={ground + 4} x2={W / 2 + 70} y2={ground + 34} strokeWidth={width(part.floor)} />}
      </g>
      <g className="text-[15px] font-semibold" fill={HOT}>
        {part.roof > 0 && <text x={W / 2 + 14} y={top - (flat ? 30 : 86)}>{label(part.roof)}</text>}
        {part.left > 0 && <text x={x0 - 66} y={top + wallH / 2 + 8} textAnchor="start">{label(part.left)}</text>}
        {part.right > 0 && <text x={x1 + 20} y={top + wallH - 40}>{label(part.right)}</text>}
        {part.window > 0 && <text x={x1 + 20} y={top + 44}>{label(part.window)}</text>}
        {part.floor > 0 && <text x={W / 2 + 82} y={ground + 26}>{label(part.floor)}</text>}
      </g>
    </svg>
  );
}

/** Потребность в тепле при разном морозе и мощность котла: видно запас и среднюю зимнюю нагрузку */
function FrostChart({ house, r, tx }: { house: House; r: HeatingResult; tx: Tx }) {
  const W = 900;
  const H = 220;
  const L = 40;
  const R = 12;
  const T = 12;
  const B = 34;
  const tMin = Math.min(-30, house.outdoor - 5);
  const tMax = 10;
  const kwMax = Math.max(r.boilerKW, heatLossKW(house, tMin)) * 1.1 || 1;
  const x = (t: number) => L + ((tMax - t) / (tMax - tMin)) * (W - L - R);
  const y = (kw: number) => T + (1 - kw / kwMax) * (H - T - B);
  const ticks = [10, 0, -10, -20, -30].filter((t) => t >= tMin);
  const line = `M${x(tMax)} ${y(heatLossKW(house, tMax))} L${x(tMin)} ${y(heatLossKW(house, tMin))}`;
  const area = `${line} L${x(tMin)} ${y(0)} L${x(tMax)} ${y(0)}Z`;
  const avg = heatLossKW(house, 0);
  const design = heatLossKW(house);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={tx.chartTitle}>
        <path d={area} fill={WARM} opacity={0.12} />
        <path d={line} stroke={WARM} strokeWidth={3} fill="none" />
        {r.boilerKW > 0 && (
          <>
            <line x1={L} x2={W - R} y1={y(r.boilerKW)} y2={y(r.boilerKW)} stroke="#1c1917" strokeDasharray="6 5" strokeWidth={2} />
            <text x={L + 6} y={y(r.boilerKW) - 6} className="text-[12px] font-semibold" fill="#1c1917">
              {tx.chartBoiler} {r.boilerKW} {tx.kw}
            </text>
          </>
        )}
        <circle cx={x(0)} cy={y(avg)} r={5} fill="#fff" stroke={WARM} strokeWidth={2.5} />
        <text x={x(0) + 8} y={y(avg) + 18} className="fill-muted text-[12px]">
          {tx.chartAvg}
        </text>
        <circle cx={x(house.outdoor)} cy={y(design)} r={6} fill={WARM} />
        <text x={x(house.outdoor) - 8} y={y(design) - 10} textAnchor="end" className="text-[12px] font-semibold" fill={WARM}>
          {tx.chartLoss} {design.toFixed(1).replace(".", ",")} {tx.kw}
        </text>
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 12} textAnchor="middle" className="fill-muted text-[12px]">
            {t > 0 ? `+${t}` : String(t).replace("-", "−")}
          </text>
        ))}
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#e7e5e4" />
      </svg>
      <figcaption className="text-right text-xs text-muted">{tx.chartAxis}</figcaption>
    </figure>
  );
}

function WallIcon({ q }: { q: number }) {
  const foam = q <= 0.4 ? 8 : q <= 0.6 ? 4 : 0;
  return (
    <svg viewBox="0 0 40 28" className="h-7 w-10" aria-hidden>
      <rect x={4} y={2} width={14} height={24} fill="#a8a29e" />
      {foam > 0 && <rect x={18} y={2} width={foam} height={24} fill={FOAM} />}
      {q >= 1.2 && <path d="M11 6l3 5-3 4 3 5" stroke="#fff" strokeWidth={1.5} fill="none" />}
      <path d={`M${22 + foam} 14h${12 - foam}`} stroke={HOT} strokeWidth={q >= 0.9 ? 4 : q >= 0.6 ? 2.5 : 1.5} markerEnd="" />
    </svg>
  );
}

function PlacementIcon({ value }: { value: number }) {
  const cell = (x: number, y: number, mine = false) => (
    <rect key={`${x}-${y}`} x={x * 10 + 5} y={y * 8 + 2} width={9} height={7} fill={mine ? WARM : "#e5e7eb"} />
  );
  if (value === 1)
    return (
      <svg viewBox="0 0 40 28" className="h-7 w-10" aria-hidden>
        <path d="M8 13 20 4l12 9v13H8z" fill={WARM} />
      </svg>
    );
  const mine = value <= 0.6 ? [1, 1] : [2, 0];
  return (
    <svg viewBox="0 0 40 28" className="h-7 w-10" aria-hidden>
      {[0, 1, 2].flatMap((x) => [0, 1, 2].map((y) => cell(x, y, x === mine[0] && y === mine[1])))}
    </svg>
  );
}

function FuelIcon({ fuel }: { fuel: Fuel }) {
  const Icon = fuel === "gas" ? Flame : fuel === "electric" ? Zap : TreePine;
  return <Icon className="size-6" style={{ color: WARM }} aria-hidden />;
}
