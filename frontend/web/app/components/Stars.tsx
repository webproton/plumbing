import { Star } from "lucide-react";
import { useState } from "react";

import { useT } from "~/i18n/react";

/** Пять звёзд с дробной заливкой (4,3 — четвёртая полная, пятая на треть) */
export function Stars({ value, className = "size-4" }: { value: number; className?: string }) {
  const t = useT();
  return (
    <span role="img" aria-label={t("review.ratingOf", { rating: formatRating(value) })} className="inline-flex gap-0.5">
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, value - i)) * 100;
        return (
          <span key={i} className={`relative shrink-0 ${className}`} aria-hidden>
            <Star className={`absolute inset-0 fill-line text-line ${className}`} />
            <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill}%` }}>
              <Star className={`max-w-none fill-warning text-warning ${className}`} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** «4,33» → «4,3»; целая оценка — без дробной части */
export function formatRating(value: number): string {
  return (Math.round(value * 10) / 10).toString().replace(".", ",");
}

/** Выбор оценки: пять кнопок-переключателей, работает и с клавиатуры */
export function StarsInput({ name, error }: { name: string; error?: string }) {
  const t = useT();
  const [value, setValue] = useState(0);
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <fieldset>
      <legend className="text-sm font-medium">{t("review.yourRating")}</legend>
      <div className="mt-1 flex items-center gap-1" onPointerLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <label
            key={n}
            onPointerEnter={() => setHover(n)}
            className="cursor-pointer rounded-lg p-1 has-focus-visible:outline-2 has-focus-visible:outline-brand-500"
          >
            <input
              type="radio"
              name={name}
              value={n}
              required
              className="sr-only"
              aria-label={t("review.ratingOf", { rating: n })}
              onChange={() => setValue(n)}
            />
            <Star className={`size-8 ${n <= shown ? "fill-warning text-warning" : "fill-line text-line"}`} aria-hidden />
          </label>
        ))}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </fieldset>
  );
}
