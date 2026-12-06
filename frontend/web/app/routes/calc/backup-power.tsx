import { Plus, TriangleAlert, X } from "lucide-react";
import { useMemo, useState } from "react";

import { CallbackForm } from "~/components/CallbackForm";
import { ProductCard } from "~/components/ProductCard";
import { Field, Input, Select } from "~/components/ui";
import { DEFAULT_LANG, localizePath, type Lang } from "~/i18n";
import { Link, useLang } from "~/i18n/react";
import {
  drawPerOutage,
  formatHours,
  loadOf,
  recommend,
  runtimeHours,
  simulate,
  type Device,
  type Schedule,
  type Simulation,
  type Station,
} from "~/lib/calc/backupPower";
import {
  DEVICES,
  DUTIES,
  SCHEDULES,
  TEMPLATES,
  TEXT,
  deviceFromKind,
  deviceName,
  devicesFromTemplate,
  fill,
} from "~/lib/calc/backupPower.content";
import { apiContext } from "~/lib/context.server";
import { breadcrumbJsonLd } from "~/lib/seo";
import type { ProductListItem, SearchPage } from "~/lib/types";
import type { RootData } from "~/root";

import type { Route } from "./+types/backup-power";

/** Цвета графика: «світла немає» — ночь, «світло є» — свет лампы */
const NIGHT = "#262c3f";
const LAMP = "#fff1b8";

/**
 * Станции и ИБП из каталога: раздел «Електрика і резервне живлення» (товары Vitals и др.),
 * а для товаров без этого раздела — поиск по названию. Появятся в продаже — покажутся под расчётом сами.
 */
const PRODUCT_QUERIES: Record<string, string>[] = [
  { category: "zariadni-stantsii" },
  { category: "invertory-dbzh" },
  { search: "зарядна станція" },
  { search: "інвертор" },
];

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const pages = await Promise.all(
    PRODUCT_QUERIES.map((query) =>
      api
        .get<SearchPage<ProductListItem>>("/products/", { query: { ...query, page_size: 4 } })
        .catch(() => null),
    ),
  );
  const seen = new Set<number>();
  const products = pages
    .flatMap((p) => p?.results ?? [])
    .filter((p) => !/гідро|гидро|генератор/i.test(p.name) && !seen.has(p.id) && seen.add(p.id))
    .slice(0, 4);
  return { products };
}

export function meta({ matches }: Route.MetaArgs) {
  const root = matches[0]?.loaderData as RootData | undefined;
  const lang = (root?.lang as Lang) ?? DEFAULT_LANG;
  const tx = TEXT[lang];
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
        { name: tx.hubCard, url: `${origin}${localizePath(lang, "/calculators/backup-power")}` },
      ]),
    },
  ];
}

type Mode = "pick" | "own";
const START = TEMPLATES[1];

export default function BackupPower({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = TEXT[lang];
  const units = { h: tx.h, m: tx.m };
  const hours = (h: number) => formatHours(h, units);
  const num = (n: number) => new Intl.NumberFormat(lang === "ru" ? "ru-UA" : "uk-UA").format(n);

  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [devices, setDevices] = useState<Device[]>(() => devicesFromTemplate(START));
  const [schedule, setSchedule] = useState<Schedule>(START.schedule);
  const [mode, setMode] = useState<Mode>("pick");
  const [own, setOwn] = useState<Station>({ capacityWh: 1024, outputW: 1800, chargeW: 1200 });

  const load = useMemo(() => loadOf(devices), [devices]);
  const rec = useMemo(() => recommend(load, schedule), [load, schedule]);
  const station: Station =
    mode === "own" ? own : { capacityWh: rec.capacityWh, outputW: rec.outputW, chargeW: rec.chargeW };
  const sim = useMemo(
    () => (load.avgW > 0 && station.capacityWh > 0 ? simulate(station, load, schedule) : null),
    [load, schedule, station.capacityWh, station.chargeW], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const applyTemplate = (id: string) => {
    const tpl = TEMPLATES.find((t) => t.id === id)!;
    setTemplateId(id);
    setDevices(devicesFromTemplate(tpl));
    setSchedule(tpl.schedule);
  };
  const editDevices = (next: Device[]) => {
    setTemplateId(null);
    setDevices(next);
  };
  const patch = (id: string, change: Partial<Device>) =>
    editDevices(devices.map((d) => (d.id === id ? { ...d, ...change } : d)));

  const kinds = new Set(devices.filter((d) => d.qty > 0).map((d) => d.kind));
  const needsSine = ["boiler", "circ", "well", "pumpStation"].some((k) => kinds.has(k));
  const hasMotor = devices.some((d) => d.qty > 0 && d.surge > 1);

  const answer = describe();
  function describe(): { title: string; lines: string[]; bad: boolean; short: string } {
    if (load.avgW <= 0) return { title: tx.nothing, lines: [], bad: false, short: tx.nothing };
    const off = hours(schedule.off);
    const on = hours(schedule.on);
    if (mode === "pick") {
      const title = fill(tx.pickTitle, { cap: num(rec.capacityWh), out: num(rec.outputW) });
      const lines = [fill(tx.pickText, { off }), schedule.on > 0 ? fill(tx.pickCharge, { on, charge: num(rec.chargeW) }) : tx.pickNoReturn];
      return { title, lines, bad: false, short: title };
    }
    const lines: string[] = [];
    let title: string;
    let bad = false;
    if (sim?.emptyAt != null) {
      bad = true;
      title = fill(tx.failTitle, { empty: hours(sim.emptyAt) });
      lines.push(fill(tx.failText, { off, cap: num(rec.capacityWh) }));
    } else {
      title = fill(tx.okTitle, { runtime: hours(runtimeHours(own.capacityWh, load.avgW)) });
      lines.push(fill(tx.okText, { off, min: Math.round((sim?.minSoc ?? 1) * 100) }));
    }
    if (sim && !sim.recovers && schedule.on > 0) lines.push(fill(tx.notRecovers, { on }));
    return { title, lines, bad, short: title };
  }

  const warnings: string[] = [];
  if (load.avgW > 0) {
    if (mode === "own" && own.outputW < load.peakW)
      warnings.push(fill(tx.overload, { out: num(own.outputW), peak: num(load.peakW) }));
    if (hasMotor) warnings.push(fill(tx.surge, { surge: num(rec.surgeW) }));
    if (needsSine) warnings.push(tx.pureSine);
  }

  const comment = [
    `${tx.hubCard} (${lang})`,
    devices
      .filter((d) => d.qty > 0)
      .map((d) => `${deviceName(d, lang)} ×${d.qty}, ${d.watts} ${tx.w}`)
      .join("; "),
    `${tx.schedule}: ${fill(tx.scheduleChip, { off: hours(schedule.off), on: hours(schedule.on) })}`,
    mode === "own"
      ? `${tx.modeOwn}: ${own.capacityWh} ${tx.wh}, ${own.outputW} ${tx.w}, ${tx.charge} ${own.chargeW}`
      : "",
    `${fill(tx.kitCapacity, { cap: num(rec.capacityWh) })}; ${fill(tx.kitOutput, { out: num(rec.outputW) })}; ${fill(tx.kitSurge, { surge: num(rec.surgeW) })}`,
    answer.title,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1000);

  return (
    <div className="pb-20 lg:pb-0">
      <nav className="mb-3 text-sm text-muted" aria-label={tx.crumb}>
        <Link to="/calculators" className="hover:text-ink">
          {tx.crumb}
        </Link>
      </nav>
      <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">{tx.title}</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">{tx.lead}</p>

      <section className="mt-8" aria-labelledby="tpl">
        <h2 id="tpl" className="mb-3 text-sm font-medium text-muted">
          {tx.templates}
        </h2>
        <div className="flex flex-wrap gap-2">
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              aria-pressed={templateId === tpl.id}
              onClick={() => applyTemplate(tpl.id)}
              className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium hover:border-ink aria-pressed:border-[#262c3f] aria-pressed:bg-[#262c3f] aria-pressed:text-white"
            >
              {tpl.name[lang]}
            </button>
          ))}
        </div>
      </section>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="space-y-10">
          <section aria-labelledby="dev">
            <h2 id="dev" className="mb-1 text-xl font-semibold">
              {tx.devices}
            </h2>
            <p className="mb-4 text-sm text-muted">{tx.wattsHint}</p>
            <div className="hidden grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_12rem_2.5rem] gap-3 px-1 pb-2 text-sm text-muted sm:grid">
              <span>{tx.colDevice}</span>
              <span>{tx.colWatts}</span>
              <span>{tx.colQty}</span>
              <span>{tx.colDuty}</span>
            </div>
            <ul className="divide-y divide-line border-y border-line">
              {devices.map((d) => (
                <DeviceRow
                  key={d.id}
                  device={d}
                  lang={lang}
                  onChange={(change) => patch(d.id, change)}
                  onRemove={() => editDevices(devices.filter((x) => x.id !== d.id))}
                />
              ))}
            </ul>
            <label className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-brand-700">
              <Plus className="size-4" aria-hidden />
              <span className="sr-only">{tx.addDevice}</span>
              <Select
                value=""
                className="w-auto"
                onChange={(e) => e.target.value && editDevices([...devices, deviceFromKind(e.target.value)])}
              >
                <option value="">{tx.addDevice}</option>
                {Object.entries(DEVICES).map(([kind, d]) => (
                  <option key={kind} value={kind}>
                    {d.name[lang]} — {d.watts} {tx.w}
                  </option>
                ))}
              </Select>
            </label>
          </section>

          <section aria-labelledby="sched">
            <h2 id="sched" className="mb-4 text-xl font-semibold">
              {tx.schedule}
            </h2>
            <div className="mb-4 flex flex-wrap gap-2">
              {SCHEDULES.map((s) => (
                <button
                  key={`${s.off}-${s.on}`}
                  type="button"
                  aria-pressed={s.off === schedule.off && s.on === schedule.on}
                  onClick={() => setSchedule(s)}
                  className="flex items-center gap-2 rounded-full border border-line bg-white py-1.5 pr-3.5 pl-1.5 text-sm hover:border-ink aria-pressed:border-ink aria-pressed:ring-1 aria-pressed:ring-ink"
                >
                  <ScheduleGlyph schedule={s} />
                  {fill(tx.scheduleChip, { off: s.off, on: s.on })}
                </button>
              ))}
            </div>
            <div className="grid max-w-md grid-cols-2 gap-4">
              <NumberField label={tx.off} value={schedule.off} min={0.5} max={24} step={0.5}
                onChange={(off) => setSchedule({ ...schedule, off: Math.max(0.5, off) })} />
              <NumberField label={tx.on} value={schedule.on} min={0} max={24} step={0.5}
                onChange={(on) => setSchedule({ ...schedule, on })} />
            </div>
          </section>

          <section aria-labelledby="st">
            <h2 id="st" className="mb-4 text-xl font-semibold">
              {tx.station}
            </h2>
            <div className="mb-4 inline-flex rounded-full border border-line bg-white p-1" role="group">
              {(["pick", "own"] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className="rounded-full px-4 py-1.5 text-sm font-medium aria-pressed:bg-[#262c3f] aria-pressed:text-white"
                >
                  {m === "pick" ? tx.modePick : tx.modeOwn}
                </button>
              ))}
            </div>
            {mode === "own" && (
              <div className="grid gap-4 sm:grid-cols-3">
                <NumberField label={tx.capacity} hint={tx.capacityHint} value={own.capacityWh} min={50} step={10}
                  onChange={(capacityWh) => setOwn({ ...own, capacityWh })} />
                <NumberField label={tx.output} hint={tx.outputHint} value={own.outputW} min={50} step={50}
                  onChange={(outputW) => setOwn({ ...own, outputW })} />
                <NumberField label={tx.charge} hint={tx.chargeHint} value={own.chargeW} min={0} step={50}
                  onChange={(chargeW) => setOwn({ ...own, chargeW })} />
              </div>
            )}
          </section>
        </div>

        <aside id="answer" className="scroll-mt-20 lg:sticky lg:top-20" aria-live="polite">
          <div className="rounded-[var(--radius-card)] border border-line bg-white p-5 sm:p-6">
            <p className={`text-2xl leading-tight font-bold tracking-tight text-balance tabular-nums ${answer.bad ? "text-danger" : ""}`}>
              {answer.title}
            </p>
            {answer.lines.map((line) => (
              <p key={line} className="mt-2 text-muted">
                {line}
              </p>
            ))}
            {sim && <DayChart sim={sim} schedule={schedule} tx={tx} hours={hours} />}
            {load.avgW > 0 && (
              <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4 text-sm">
                <Stat label={tx.avg} value={`${num(load.avgW)}\u00a0${tx.w}`} />
                <Stat label={tx.peak} value={`${num(load.peakW)}\u00a0${tx.w}`} />
                <Stat label={tx.startPeak} value={`${num(load.surgeW)}\u00a0${tx.w}`} />
                <Stat label={tx.draw} value={`${num(Math.round(drawPerOutage(load, schedule)))}\u00a0${tx.wh}`} />
              </dl>
            )}
            {warnings.length > 0 && (
              <ul className="mt-4 space-y-2 text-sm">
                {warnings.map((w) => (
                  <li key={w} className="flex gap-2">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {load.avgW > 0 && (
        <section className="mt-14 grid gap-8 lg:grid-cols-2" aria-labelledby="kit">
          <div>
            <h2 id="kit" className="mb-4 text-xl font-semibold">
              {tx.kitTitle}
            </h2>
            <ul className="space-y-2">
              {[
                fill(tx.kitCapacity, { cap: num(rec.capacityWh) }),
                fill(tx.kitOutput, { out: num(rec.outputW) }),
                hasMotor ? fill(tx.kitSurge, { surge: num(rec.surgeW) }) : "",
                rec.chargeW ? fill(tx.kitCharge, { charge: num(rec.chargeW) }) : "",
                tx.kitBattery,
              ]
                .filter(Boolean)
                .map((line) => (
                  <li key={line} className="flex gap-3">
                    <span className="mt-2 size-2 shrink-0 rounded-full bg-[#262c3f]" aria-hidden />
                    <span>{line}</span>
                  </li>
                ))}
            </ul>
          </div>
          <div className="rounded-[var(--radius-card)] bg-[#262c3f] p-6 text-white">
            <h2 className="text-xl font-semibold text-[#ffe48a]">{tx.leadTitle}</h2>
            <p className="mt-2 mb-4 text-white/80">{tx.leadText}</p>
            <div className="[&_.text-success]:text-[#ffe48a] [&_.text-danger]:text-[#ffb4a8] [&_input]:text-ink">
              <CallbackForm comment={comment} submitLabel={tx.leadButton} thanks={tx.leadThanks} />
            </div>
          </div>
        </section>
      )}

      {loaderData.products.length > 0 && (
        <section className="mt-12" aria-labelledby="prod">
          <h2 id="prod" className="mb-4 text-xl font-semibold">
            {tx.kitProducts}
          </h2>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {loaderData.products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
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
              <details key={q} className="group py-3">
                <summary className="cursor-pointer font-medium marker:text-muted">{q}</summary>
                <p className="mt-2 text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>

      <a
        href="#answer"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-white/95 px-4 py-3 backdrop-blur lg:hidden"
      >
        <span className={`truncate font-semibold tabular-nums ${answer.bad ? "text-danger" : ""}`}>{answer.short}</span>
        <span className="shrink-0 text-sm font-medium text-brand-700">{tx.mobileBar}</span>
      </a>
    </div>
  );
}

function DeviceRow({
  device,
  lang,
  onChange,
  onRemove,
}: {
  device: Device;
  lang: Lang;
  onChange: (change: Partial<Device>) => void;
  onRemove: () => void;
}) {
  const tx = TEXT[lang];
  const kind = DEVICES[device.kind] ?? DEVICES.custom;
  const name = deviceName(device, lang);
  return (
    <li className="grid grid-cols-[1fr_1fr_2.5rem] gap-x-3 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_12rem_2.5rem] sm:items-center">
      <div className="col-span-2 col-start-1 row-start-1 min-w-0 sm:col-span-1">
        {device.kind === "custom" ? (
          <Input
            value={device.name ?? ""}
            placeholder={kind.name[lang]}
            aria-label={tx.customName}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        ) : (
          <p className="font-medium">{name}</p>
        )}
        {kind.hint && <p className="text-sm text-muted">{kind.hint[lang]}</p>}
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${tx.remove}: ${name}`}
        className="col-start-3 row-start-1 grid size-10 place-items-center justify-self-end rounded-full text-muted hover:bg-surface hover:text-ink sm:col-start-5"
      >
        <X className="size-4" aria-hidden />
      </button>
      <label className="flex items-center gap-2 sm:block">
        <span className="text-sm text-muted sm:sr-only">{tx.colWatts}</span>
        <Input type="number" inputMode="numeric" min={1} max={10000} value={device.watts || ""}
          onChange={(e) => onChange({ watts: Number(e.target.value) || 0 })} className="tabular-nums" />
      </label>
      <label className="flex items-center gap-2 sm:block">
        <span className="text-sm text-muted sm:sr-only">{tx.colQty}</span>
        <Input type="number" inputMode="numeric" min={0} max={50} value={device.qty}
          onChange={(e) => onChange({ qty: Math.max(0, Number(e.target.value) || 0) })} className="tabular-nums" />
      </label>
      <label className="col-span-3 sm:col-span-1">
        <span className="sr-only">{tx.colDuty}</span>
        <Select value={device.duty} onChange={(e) => onChange({ duty: Number(e.target.value) })}>
          {DUTIES.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label[lang]}
            </option>
          ))}
        </Select>
      </label>
    </li>
  );
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  step,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <Field label={label} hint={hint}>
      {(props) => (
        <Input {...props} type="number" inputMode="decimal" min={min} max={max} step={step} value={value || ""}
          onChange={(e) => onChange(Number(e.target.value) || 0)} className="tabular-nums" />
      )}
    </Field>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** Маленькая полоска графика на кнопке: тёмная часть — без света, светлая — со светом */
function ScheduleGlyph({ schedule }: { schedule: Schedule }) {
  const total = schedule.off + schedule.on || 1;
  return (
    <span className="flex h-5 w-9 overflow-hidden rounded-full border border-line" aria-hidden>
      <span style={{ width: `${(schedule.off / total) * 100}%`, background: NIGHT }} />
      <span style={{ width: `${(schedule.on / total) * 100}%`, background: LAMP }} />
    </span>
  );
}

/** Сутки: полосы «нет / есть свет» и линия заряда станции */
function DayChart({
  sim,
  schedule,
  tx,
  hours,
}: {
  sim: Simulation;
  schedule: Schedule;
  tx: (typeof TEXT)["uk"];
  hours: (h: number) => string;
}) {
  const W = 480;
  const H = 200;
  const L = 36;
  const R = 6;
  const T = 8;
  const B = 26;
  const x = (t: number) => L + (t / 24) * (W - L - R);
  const y = (s: number) => T + (1 - s) * (H - T - B);
  const bands: { from: number; to: number; grid: boolean }[] = [];
  const cycle = schedule.on > 0 ? schedule.off + schedule.on : 24;
  for (let start = 0; start < 24; start += cycle) {
    bands.push({ from: start, to: Math.min(24, start + schedule.off), grid: false });
    if (schedule.on > 0 && start + schedule.off < 24)
      bands.push({ from: start + schedule.off, to: Math.min(24, start + cycle), grid: true });
  }
  const line = sim.points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.soc).toFixed(1)}`).join("");
  const empty = sim.points
    .map((p, i) => (p.soc === 0 && !p.grid ? `${sim.points[i - 1]?.soc === 0 ? "L" : "M"}${x(p.t).toFixed(1)} ${y(0)}` : ""))
    .join("");
  return (
    <figure className="mt-5">
      <figcaption className="mb-2 text-sm font-medium">{tx.chartTitle}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={tx.chartTitle}>
        {bands.map((b) => (
          <rect key={b.from} x={x(b.from)} y={T} width={x(b.to) - x(b.from)} height={H - T - B} fill={b.grid ? LAMP : NIGHT} />
        ))}
        {[1, 0.5, 0].map((s) => (
          <g key={s}>
            <line x1={L} x2={W - R} y1={y(s)} y2={y(s)} stroke="#fff" strokeOpacity={0.25} strokeDasharray="3 4" />
            <text x={L - 6} y={y(s) + 4} textAnchor="end" className="fill-muted text-[11px]">
              {s * 100}%
            </text>
          </g>
        ))}
        {[0, 4, 8, 12, 16, 20, 24].map((t) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">
            {t}
          </text>
        ))}
        <path d={line} fill="none" stroke="#fff" strokeWidth={6} strokeLinejoin="round" strokeOpacity={0.9} />
        <path d={line} fill="none" stroke="oklch(0.51 0.14 228)" strokeWidth={3} strokeLinejoin="round" />
        {empty && <path d={empty} fill="none" stroke="oklch(0.58 0.2 25)" strokeWidth={4} />}
        {sim.emptyAt != null && (
          <circle cx={x(sim.emptyAt)} cy={y(0)} r={5} fill="oklch(0.58 0.2 25)" stroke="#fff" strokeWidth={2}>
            <title>{hours(sim.emptyAt)}</title>
          </circle>
        )}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm" style={{ background: NIGHT }} aria-hidden /> {tx.chartLegendOff}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-line" style={{ background: LAMP }} aria-hidden /> {tx.chartLegendOn}
        </span>
        <span className="ml-auto">{tx.chartAxis}</span>
      </div>
    </figure>
  );
}
