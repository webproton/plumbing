import { Minus, Plus, type LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

/** Ползунок калькулятора: подпись, крупное значение и сама шкала — менять пальцем, а не вписывать цифры */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  hint,
  accent = "#ea580c",
  format = (n) => String(n).replace(".", ","),
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (n: number) => void;
  hint?: ReactNode;
  accent?: string;
  format?: (n: number) => string;
}) {
  const id = useId();
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm text-muted">
          {label}
        </label>
        <output htmlFor={id} className="text-lg font-semibold tabular-nums">
          {format(value)}
          {unit && <span className="ml-1 text-sm font-normal text-muted">{unit}</span>}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 h-8 w-full cursor-pointer"
        style={{ accentColor: accent }}
      />
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Ряд кнопок-вариантов (одна выбрана) с картинкой над подписью */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm text-muted">{label}</legend>
      <div className={`grid gap-2 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none ${options.length > 3 ? "grid-cols-2" : "grid-cols-3"}`}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            title={o.title}
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border border-line bg-white px-2 py-2 text-center text-xs leading-tight font-medium hover:border-ink aria-pressed:border-ink aria-pressed:ring-1 aria-pressed:ring-ink"
          >
            {o.icon}
            <span>{o.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export const AMBER_TONE = { line: "#d9a514", bg: "#fffbea", icon: "#ffe48a", ink: "#5b4300" };
export const WATER_TONE = { line: "#4f9fd1", bg: "#eef7fd", icon: "#bfe0f5", ink: "#0b4a6f" };

/** Плитка «что включено / открыто»: касание включает, дальше — «больше / меньше» */
export function CountTile({
  icon: Icon,
  name,
  note,
  qty,
  more,
  less,
  tone = AMBER_TONE,
  onQty,
}: {
  icon: LucideIcon;
  name: string;
  note: string;
  qty: number;
  more: string;
  less: string;
  tone?: typeof AMBER_TONE;
  onQty: (qty: number) => void;
}) {
  const on = qty > 0;
  const step = "grid size-8 place-items-center rounded-full hover:bg-black/5";
  return (
    <li
      className={`flex flex-col rounded-xl border ${on ? "" : "border-line bg-white hover:border-ink"}`}
      style={on ? { borderColor: tone.line, background: tone.bg } : undefined}
    >
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onQty(on ? 0 : 1)}
        className="flex flex-1 items-start gap-2.5 rounded-xl p-2.5 text-left"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: on ? tone.icon : "#f1f2f5" }}>
          <Icon className="size-5" strokeWidth={1.75} color={on ? tone.ink : "#7a8090"} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] leading-tight font-medium">{name}</span>
          <span className="block text-xs text-muted tabular-nums">{note}</span>
        </span>
      </button>
      {on && (
        <span className="flex items-center justify-between px-1.5 pb-1.5">
          <button type="button" aria-label={`${less}: ${name}`} onClick={() => onQty(qty - 1)} className={step}>
            <Minus className="size-4" aria-hidden />
          </button>
          <span className="text-sm font-semibold tabular-nums">{qty}</span>
          <button type="button" aria-label={`${more}: ${name}`} onClick={() => onQty(Math.min(50, qty + 1))} className={step}>
            <Plus className="size-4" aria-hidden />
          </button>
        </span>
      )}
    </li>
  );
}
