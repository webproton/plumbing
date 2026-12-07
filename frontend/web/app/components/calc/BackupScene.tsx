import {
  BatteryCharging,
  Cctv,
  CookingPot,
  CreditCard,
  Droplets,
  Flame,
  Laptop,
  Lightbulb,
  Microwave,
  Monitor,
  Plug,
  RefreshCw,
  Refrigerator,
  Router,
  Smartphone,
  Snowflake,
  Tv,
  Waves,
  type LucideIcon,
} from "lucide-react";

import type { Device, Point, Schedule, Simulation } from "~/lib/calc/backupPower";
import type { TEXT } from "~/lib/calc/backupPower.content";

type Tx = (typeof TEXT)["uk"];

/** «Світла немає» — ночь, «світло є» — свет лампы */
export const NIGHT = "#262c3f";
export const LAMP = "#fff1b8";
export const CHARGE = "#16a34a";
const LOW = "#dc2626";
const AMBER = "#e0a800";

export const ICONS: Record<string, LucideIcon> = {
  router: Router,
  led: Lightbulb,
  phone: Smartphone,
  laptop: Laptop,
  pc: Monitor,
  tv: Tv,
  fridge: Refrigerator,
  freezer: Snowflake,
  boiler: Flame,
  circ: RefreshCw,
  well: Waves,
  pumpStation: Droplets,
  kettle: CookingPot,
  microwave: Microwave,
  cctv: Cctv,
  pos: CreditCard,
};

/** Маленькая полоска графика на кнопке: тёмная часть — без света, светлая — со светом */
export function ScheduleGlyph({ schedule }: { schedule: Schedule }) {
  const total = schedule.off + schedule.on || 1;
  return (
    <span className="border-line flex h-5 w-9 overflow-hidden rounded-full border" aria-hidden>
      <span style={{ width: `${(schedule.off / total) * 100}%`, background: NIGHT }} />
      <span style={{ width: `${(schedule.on / total) * 100}%`, background: LAMP }} />
    </span>
  );
}

/** Дом в разрезе: приборы горят, пока в станции есть заряд или дали свет; рядом с домом — сама станция */
export function NightScene({ devices, now, time, tx }: { devices: Device[]; now: Point; time: string; tx: Tx }) {
  const W = 640;
  const H = 320;
  const ground = 288;
  const cell = { w: 88, h: 78 };
  const x0 = 60;
  const right = x0 + cell.w * 4;
  const top = ground - cell.h * 2 - 12;
  const powered = now.grid || now.soc > 0;
  const shown = devices.slice(0, 8);
  const extra = devices.length - shown.length;
  const soc = Math.round(now.soc * 100);
  const level = now.grid || soc > 50 ? CHARGE : soc > 20 ? AMBER : LOW;
  const ink = now.grid ? "#1f2937" : "#fff";
  const wall = now.grid ? "#8b93a7" : "#4a5370";
  const thing = powered ? "#5b4300" : "#5d6684";
  const state = now.grid ? tx.chartLegendOn : tx.chartLegendOff;
  const fade = "transition-[fill] duration-300 motion-reduce:transition-none";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${time}, ${state}: ${soc}%`}>
      <rect width={W} height={H} fill={now.grid ? "#e8f1fb" : NIGHT} className={fade} />
      {!now.grid && (
        <g fill="#fff" opacity={0.7}>
          {Array.from({ length: 16 }, (_, i) => (
            <circle key={i} cx={(i * 83 + 30) % W} cy={50 + ((i * 37) % 60)} r={i % 4 ? 1 : 1.7} />
          ))}
        </g>
      )}
      {/* столб и провод: пунктир — света в сети нет */}
      <path d={`M612 ${ground} V70 M596 84 H628`} stroke={now.grid ? "#6b7280" : "#4a5370"} strokeWidth={4} />
      <path
        d={`M600 84 Q520 130 ${right + 10} ${top + 6}`}
        fill="none"
        stroke={now.grid ? AMBER : "#4a5370"}
        strokeWidth={3}
        strokeDasharray={now.grid ? undefined : "4 7"}
      />
      <rect y={ground} width={W} height={H - ground} fill={now.grid ? "#cbd5c0" : "#1b2030"} className={fade} />

      <path d={`M${x0 - 26} ${top - 2} L${x0 + cell.w * 2} ${top - 70} L${right + 26} ${top - 2}Z`} fill={wall} />
      <rect x={x0 - 10} y={top - 4} width={cell.w * 4 + 20} height={ground - top + 4} fill={wall} />
      {Array.from({ length: 8 }, (_, i) => {
        const x = x0 + (i % 4) * cell.w;
        const y = top + Math.floor(i / 4) * (cell.h + 6);
        const d = shown[i];
        const Icon = d ? (ICONS[d.kind] ?? Plug) : null;
        const room = d ? (powered ? LAMP : "#1b2030") : now.grid ? "#b6bdcc" : "#323a54";
        return (
          <g key={i}>
            <rect x={x + 2} y={y} width={cell.w - 4} height={cell.h} rx={3} fill={room} className={fade} />
            {d && Icon && (
              <>
                <Icon x={x + cell.w / 2 - 19} y={y + 11} width={38} height={38} strokeWidth={1.5} color={thing} />
                <text x={x + cell.w / 2} y={y + 68} textAnchor="middle" className="text-[13px] font-semibold" fill={thing}>
                  {d.qty > 1 ? `${d.qty}×` : ""}
                  {d.watts} {tx.w}
                </text>
              </>
            )}
          </g>
        );
      })}
      {extra > 0 && (
        <text x={x0 + cell.w * 2} y={top - 20} textAnchor="middle" className="text-[14px] font-semibold" fill="#fff">
          +{extra}
        </text>
      )}

      {/* станция и уровень заряда */}
      <path d={`M${right + 10} ${ground - 26} H478`} stroke={powered ? AMBER : "#4a5370"} strokeWidth={4} />
      <g transform="translate(478 168)">
        <path d="M28 0 V-12 H76 V0" fill="none" stroke={ink} strokeWidth={5} strokeLinejoin="round" />
        <rect width={104} height={120} rx={12} fill={now.grid ? "#fff" : "#12151f"} stroke={ink} strokeWidth={3} />
        <rect x={9} y={9 + 102 * (1 - now.soc)} width={86} height={102 * now.soc} rx={6} fill={level} />
        <text
          x={52}
          y={58}
          textAnchor="middle"
          className="text-[30px] font-bold tabular-nums"
          fill={now.grid && soc < 65 ? "#1f2937" : "#fff"}
        >
          {soc}%
        </text>
        {now.grid && (
          <BatteryCharging x={38} y={76} width={28} height={28} color={soc < 25 ? "#1f2937" : "#fff"} />
        )}
      </g>
      <text x={24} y={34} className="text-[18px] font-semibold tabular-nums" fill={ink}>
        {time}, {state}
      </text>
    </svg>
  );
}

/** Сутки полосой: ночь и свет по графику, линия заряда; ползунок двигает время на рисунке дома */
export function DayStrip({
  sim,
  schedule,
  hour,
  now,
  time,
  tx,
  onPick,
}: {
  sim: Simulation;
  schedule: Schedule;
  hour: number;
  now: Point;
  time: string;
  tx: Tx;
  onPick: (h: number) => void;
}) {
  const W = 800;
  const H = 96;
  const x = (t: number) => (t / 24) * W;
  const y = (s: number) => 8 + (1 - s) * (H - 16);
  const light: [number, number][] = [];
  if (schedule.on > 0)
    for (let s = schedule.off; s < 24; s += schedule.off + schedule.on)
      light.push([s, Math.min(24, s + schedule.on)]);
  const line = sim.points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.soc).toFixed(1)}`).join("");
  return (
    <div>
      <p className="text-muted mb-2 text-sm">{tx.scrub}</p>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block h-24 w-full rounded-xl"
          role="img"
          aria-label={tx.chartTitle}
        >
          <rect width={W} height={H} fill={NIGHT} />
          {light.map(([a, b]) => (
            <rect key={a} x={x(a)} width={x(b) - x(a)} height={H} fill={LAMP} />
          ))}
          <path d={line} fill="none" stroke="#fff" strokeWidth={6} vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke={CHARGE} strokeWidth={3} vectorEffect="non-scaling-stroke" />
        </svg>
        <span
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#ea580c]"
          style={{ left: `${(hour / 24) * 100}%` }}
          aria-hidden
        >
          <span
            className="absolute left-1/2 size-4 -translate-1/2 rounded-full border-2 border-white bg-[#ea580c]"
            style={{ top: `${(y(now.soc) / H) * 100}%` }}
          />
        </span>
        <input
          type="range"
          min={0}
          max={24}
          step={0.25}
          value={hour}
          aria-label={tx.scrub}
          aria-valuetext={`${time}, ${Math.round(now.soc * 100)}%`}
          onChange={(e) => onPick(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-ew-resize touch-pan-y opacity-0 focus-visible:opacity-30"
        />
      </div>
      <div className="text-muted mt-1 flex justify-between text-xs tabular-nums" aria-hidden>
        {[0, 4, 8, 12, 16, 20, 24].map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      <div className="text-muted mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm" style={{ background: NIGHT }} aria-hidden /> {tx.chartLegendOff}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="border-line size-3 rounded-sm border" style={{ background: LAMP }} aria-hidden />{" "}
          {tx.chartLegendOn}
        </span>
        <span className="ml-auto">{tx.chartAxis}</span>
      </div>
    </div>
  );
}
