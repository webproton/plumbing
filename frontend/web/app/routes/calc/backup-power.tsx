import { Plug } from "lucide-react";
import { useMemo, useState } from "react";

import { CHARGE, DayStrip, ICONS, NIGHT, NightScene, ScheduleGlyph } from "~/components/calc/BackupScene";
import { Answer, CalcBoard, CalcShell, LeadBox, ProductRow, Tile, Warn } from "~/components/calc/Shell";
import { CountTile, Slider } from "~/components/calc/Slider";
import { Input, Select } from "~/components/ui";
import type { Lang } from "~/i18n";
import { useLang } from "~/i18n/react";
import {
  drawPerOutage,
  formatHours,
  loadOf,
  recommend,
  runtimeHours,
  simulate,
  type Device,
  type Schedule,
  type Station,
} from "~/lib/calc/backupPower";
import {
  DEVICES,
  DUTIES,
  SCHEDULES,
  STATIONS,
  TEMPLATES,
  TEXT,
  deviceFromKind,
  deviceName,
  devicesFromTemplate,
  fill,
} from "~/lib/calc/backupPower.content";
import { calcMeta, calcProducts, numberFormat, slim } from "~/lib/calc/page";
import { apiContext } from "~/lib/context.server";
import type { RootData } from "~/root";

import type { Route } from "./+types/backup-power";

/**
 * Станции и ИБП — только из своих категорий: поиск по названию находил сантехнику («дивертор», «картридж»).
 * Появятся в продаже — покажутся под расчётом сами, до того блока нет.
 */
export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const pages = await Promise.all(
    ["zariadni-stantsii", "invertory-dbzh"].map((category) => calcProducts(api, { category })),
  );
  return { products: pages.flat().slice(0, 4).map(slim) };
}

export function meta({ matches }: Route.MetaArgs) {
  return calcMeta(TEXT, "/calculators/backup-power", matches[0]?.loaderData as RootData | undefined);
}

type Mode = "pick" | "own";
type Tx = (typeof TEXT)["uk"];
const START = TEMPLATES[3];
const pill =
  "rounded-xl border border-line bg-white hover:border-ink aria-pressed:border-ink aria-pressed:ring-1 aria-pressed:ring-ink";

export default function BackupPower({ loaderData }: Route.ComponentProps) {
  const lang = useLang();
  const tx = TEXT[lang];
  const num = numberFormat(lang);
  const hours = (h: number) => formatHours(h, { h: tx.h, m: tx.m });

  const [templateId, setTemplateId] = useState<string | null>(START.id);
  const [devices, setDevices] = useState<Device[]>(() => devicesFromTemplate(START));
  const [schedule, setSchedule] = useState<Schedule>(START.schedule);
  const [mode, setMode] = useState<Mode>("pick");
  const [own, setOwn] = useState<Station>(STATIONS[2]);
  // час на рисунке; null — конец отключения, он сам едет за графиком
  const [picked, setPicked] = useState<number | null>(null);

  const load = useMemo(() => loadOf(devices), [devices]);
  const rec = useMemo(() => recommend(load, schedule), [load, schedule]);
  const { capacityWh, chargeW } = mode === "own" ? own : rec;
  const sim = useMemo(
    () => simulate({ capacityWh, outputW: 0, chargeW }, load, schedule),
    [load, schedule, capacityWh, chargeW],
  );
  const hour = picked ?? Math.min(24, schedule.off);
  const now = sim.points[Math.round(hour * 12)] ?? sim.points[0];
  const some = load.avgW > 0;

  const editDevices = (next: Device[]) => {
    setTemplateId(null);
    setDevices(next);
  };
  const changeSchedule = (next: Schedule) => {
    setSchedule(next);
    setPicked(null);
  };
  const applyTemplate = (id: string) => {
    const tpl = TEMPLATES.find((t) => t.id === id)!;
    setTemplateId(id);
    setDevices(devicesFromTemplate(tpl));
    changeSchedule(tpl.schedule);
  };
  const patch = (id: string, change: Partial<Device>) =>
    editDevices(devices.map((d) => (d.id === id ? { ...d, ...change } : d)));
  const setQty = (kind: string, qty: number) => {
    const device = devices.find((d) => d.kind === kind);
    if (!device) editDevices([...devices, deviceFromKind(kind, 1, kind)]);
    else if (qty <= 0) editDevices(devices.filter((d) => d.kind !== kind));
    else patch(device.id, { qty });
  };

  const needsSine = devices.some((d) => ["boiler", "circ", "well", "pumpStation"].includes(d.kind));
  const hasMotor = devices.some((d) => d.surge > 1);
  const off = hours(schedule.off);
  const on = hours(schedule.on);
  const runtime = hours(runtimeHours(own.capacityWh, load.avgW));
  const bad = some && mode === "own" && sim.emptyAt != null;
  const empty = hours(sim.emptyAt ?? 0);
  const need = `${fill(tx.kitCapacity, { cap: num(rec.capacityWh) })}, ${num(rec.outputW)}\u00a0${tx.w}`;
  const short = !some
    ? tx.nothing
    : mode === "pick"
      ? need
      : bad
        ? fill(tx.failTitle, { empty })
        : fill(tx.okTitle, { runtime });

  const comment = [
    `${tx.hubCard} (${lang})`,
    devices.map((d) => `${deviceName(d, lang)} ×${d.qty}, ${d.watts} ${tx.w}`).join("; "),
    `${tx.schedule}: ${fill(tx.scheduleChip, { off, on })}`,
    `${need}; ${fill(tx.kitSurge, { surge: num(rec.surgeW) })}`,
    mode === "own" ? `${tx.modeOwn}: ${own.capacityWh} ${tx.wh}, ${own.outputW} ${tx.w}. ${short}` : "",
  ].join("\n");

  return (
    <CalcShell
      tx={tx}
      templates={TEMPLATES.map((t) => ({ id: t.id, name: t.name[lang] }))}
      active={templateId}
      onTemplate={applyTemplate}
      answer={short}
      answerLabel={tx.mobileBar}
      bad={bad}
    >
      <CalcBoard
        label={tx.devices}
        scene={<NightScene devices={devices} now={now} time={hours(hour)} tx={tx} />}
        controls={
          <>
            <div className="sm:col-span-2">
              <DayStrip sim={sim} schedule={schedule} hour={hour} now={now} time={hours(hour)} tx={tx} onPick={setPicked} />
            </div>

            <fieldset className="min-w-0 sm:col-span-2">
              <legend className="text-sm text-muted">{tx.devicesHint}</legend>
              <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {Object.entries(DEVICES).map(([kind, d]) => {
                  const mine = devices.find((x) => x.kind === kind);
                  return (
                    <CountTile key={kind} icon={ICONS[kind] ?? Plug} name={mine ? deviceName(mine, lang) : d.name[lang]} more={tx.more} less={tx.less}
                      note={`${mine?.watts ?? d.watts}\u00a0${tx.w}`} qty={mine?.qty ?? 0} onQty={(qty) => setQty(kind, qty)} />
                  );
                })}
              </ul>
              {devices.length > 0 && (
                <details className="mt-3 rounded-xl border border-line px-4 py-3">
                  <summary className="cursor-pointer text-sm font-medium">{tx.tune}</summary>
                  <p className="mt-2 text-sm text-muted">{tx.wattsHint}</p>
                  <ul className="mt-2 divide-y divide-line">
                    {devices.map((d) => (
                      <TuneRow key={d.id} device={d} lang={lang} tx={tx} onChange={(change) => patch(d.id, change)} />
                    ))}
                  </ul>
                </details>
              )}
            </fieldset>

            <div className="sm:col-span-2">
              <p className="mb-2 text-sm text-muted">{tx.schedule}</p>
              <div className="flex flex-wrap gap-2">
                {SCHEDULES.map((s) => (
                  <button
                    key={`${s.off}-${s.on}`}
                    type="button"
                    aria-pressed={s.off === schedule.off && s.on === schedule.on}
                    onClick={() => changeSchedule(s)}
                    className={`${pill} flex items-center gap-2 px-2.5 py-2 text-sm`}
                  >
                    <ScheduleGlyph schedule={s} />
                    {fill(tx.scheduleChip, { off: s.off, on: s.on })}
                  </button>
                ))}
              </div>
            </div>
            <Slider label={tx.off} unit={tx.h} value={schedule.off} min={1} max={24} step={0.5} accent={NIGHT}
              onChange={(v) => changeSchedule({ ...schedule, off: v })} />
            <Slider label={tx.on} unit={tx.h} value={schedule.on} min={0} max={24} step={0.5} accent="#d97706"
              onChange={(v) => changeSchedule({ ...schedule, on: v })} />

            <div className="min-w-0 space-y-4 sm:col-span-2">
              <div className="inline-flex rounded-full border border-line bg-white p-1" role="group" aria-label={tx.station}>
                {(["pick", "own"] as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                    className="rounded-full px-4 py-1.5 text-sm font-medium aria-pressed:bg-ink aria-pressed:text-white"
                  >
                    {m === "pick" ? tx.modePick : tx.modeOwn}
                  </button>
                ))}
              </div>
              {mode === "own" && (
                <>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {STATIONS.map((s) => (
                      <button
                        key={s.capacityWh}
                        type="button"
                        aria-pressed={own.capacityWh === s.capacityWh}
                        onClick={() => setOwn(s)}
                        className={`${pill} px-2 py-2 text-center text-sm font-semibold tabular-nums`}
                      >
                        {num(s.capacityWh)}
                        <span className="block text-xs font-normal text-muted">{tx.wh}</span>
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
                    <Slider label={tx.capacity} unit={tx.wh} hint={tx.capacityHint} value={own.capacityWh} min={100} max={10000} step={4}
                      accent={CHARGE} format={num} onChange={(v) => setOwn({ ...own, capacityWh: v })} />
                    <Slider label={tx.output} unit={tx.w} hint={tx.outputHint} value={own.outputW} min={100} max={8000} step={100}
                      accent={CHARGE} format={num} onChange={(v) => setOwn({ ...own, outputW: v })} />
                    <Slider label={tx.charge} unit={tx.w} hint={tx.chargeHint} value={own.chargeW} min={50} max={3500} step={50}
                      accent={CHARGE} format={num} onChange={(v) => setOwn({ ...own, chargeW: v })} />
                  </div>
                </>
              )}
            </div>
          </>
        }
        answer={
          some ? (
            <>
              {mode === "pick" ? (
                <Answer label={tx.needStation} value={num(rec.capacityWh)} unit={tx.wh}>
                  <p className="text-base font-semibold text-white">{fill(tx.kitOutput, { out: num(rec.outputW) })}</p>
                  <p>{fill(tx.pickText, { off })}</p>
                  <p>{schedule.on > 0 ? fill(tx.pickCharge, { on, charge: num(rec.chargeW) }) : tx.pickNoReturn}</p>
                </Answer>
              ) : (
                <Answer label={bad ? tx.failLabel : tx.okLabel} value={bad ? empty : runtime} bad={bad}>
                  <p>
                    {bad
                      ? fill(tx.failText, { off, cap: num(rec.capacityWh) })
                      : fill(tx.okText, { off, min: Math.round(sim.minSoc * 100) })}
                  </p>
                  {!sim.recovers && schedule.on > 0 && <p>{fill(tx.notRecovers, { on })}</p>}
                </Answer>
              )}
              <dl className="grid grid-cols-2 gap-3">
                <Tile label={tx.avg} value={`${num(load.avgW)}\u00a0${tx.w}`} />
                <Tile label={tx.draw} value={`${num(Math.round(drawPerOutage(load, schedule)))}\u00a0${tx.wh}`} />
                <Tile label={tx.peak} value={`${num(load.peakW)}\u00a0${tx.w}`} />
                <Tile label={tx.startPeak} value={`${num(load.surgeW)}\u00a0${tx.w}`} />
              </dl>
              <Eaters devices={devices} avgW={load.avgW} lang={lang} tx={tx} num={num} />
              <div className="space-y-2">
                {mode === "own" && own.outputW < load.peakW && (
                  <Warn text={fill(tx.overload, { out: num(own.outputW), peak: num(load.peakW) })} />
                )}
                {hasMotor && <Warn text={fill(tx.surge, { surge: num(rec.surgeW) })} />}
                {needsSine && <Warn text={tx.pureSine} />}
              </div>
            </>
          ) : (
            <p className="rounded-[var(--radius-card)] border border-dashed border-line p-5 text-muted">{tx.nothing}</p>
          )
        }
      />

      {some && <LeadBox tx={tx} comment={comment} accent="#ffe48a" />}
      <ProductRow title={tx.kitProducts} products={loaderData.products} />
    </CalcShell>
  );
}

/** Точная мощность и режим одного прибора */
function TuneRow({ device, lang, tx, onChange }: { device: Device; lang: Lang; tx: Tx; onChange: (change: Partial<Device>) => void }) {
  const kind = DEVICES[device.kind] ?? DEVICES.custom;
  const name = deviceName(device, lang);
  return (
    <li className="grid items-center gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <div>
        {device.kind === "custom" && (
          <Input value={device.name ?? ""} placeholder={kind.name[lang]} aria-label={tx.customName} className="mb-2"
            onChange={(e) => onChange({ name: e.target.value })} />
        )}
        <Slider label={name} unit={tx.w} value={device.watts} min={1} max={device.kind === "custom" ? 3000 : Math.max(60, kind.watts * 2)}
          accent="#d97706" hint={kind.hint?.[lang]} onChange={(watts) => onChange({ watts })} />
      </div>
      <Select aria-label={`${tx.colDuty}: ${name}`} value={device.duty} onChange={(e) => onChange({ duty: Number(e.target.value) })}>
        {DUTIES.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label[lang]}
          </option>
        ))}
      </Select>
    </li>
  );
}

/** Кто сколько забирает: сразу видно, что выключить, чтобы хватило надолго */
function Eaters({ devices, avgW, lang, tx, num }: { devices: Device[]; avgW: number; lang: Lang; tx: Tx; num: (n: number) => string }) {
  const rows = devices
    .map((d) => ({ id: d.id, name: deviceName(d, lang), w: d.watts * d.qty * d.duty }))
    .sort((a, b) => b.w - a.w)
    .slice(0, 6);
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-white p-4">
      <p className="text-sm text-muted">{tx.eaters}</p>
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.id}>
            <span className="flex justify-between gap-3 text-xs">
              <span className="truncate">{r.name}</span>
              <span className="shrink-0 text-muted tabular-nums">
                {num(Math.round(r.w))} {tx.w}, {Math.round((r.w / avgW) * 100)}%
              </span>
            </span>
            <span className="mt-0.5 block h-2 rounded-full bg-surface">
              <span className="block h-2 rounded-full bg-[#e0a800]" style={{ width: `${(r.w / rows[0].w) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
