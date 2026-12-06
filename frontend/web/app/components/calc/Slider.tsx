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
