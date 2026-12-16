import { Scale } from "lucide-react";
import { useState } from "react";

import { Link, useT } from "~/i18n/react";
import { COMPARE_MAX, compareHref, toggleCompare, useCompare } from "~/lib/compare";

import { buttonClass } from "./ui";

/** «Порівняти»: значок на карточке (icon) или кнопка на странице товара. Выбранный товар подсвечен. */
export function CompareButton({ slug, icon = false }: { slug: string; icon?: boolean }) {
  const t = useT();
  const list = useCompare();
  const [full, setFull] = useState(false);
  const on = list.includes(slug);
  const label = on ? t("compare.remove") : t("compare.add");
  const click = () => setFull(!toggleCompare(slug));
  const note = full && !on && list.length >= COMPARE_MAX && (
    <p role="status" className={icon ? "absolute top-11 right-0 z-10 w-44 rounded-xl border border-line bg-white p-2 text-xs shadow-lg" : "w-full text-sm text-muted"}>
      {t("compare.full", { n: COMPARE_MAX })}{" "}
      <Link to={compareHref(list)} className="font-medium text-brand-700 underline">{t("compare.open")}</Link>
    </p>
  );
  if (icon) {
    return (
      <div className="absolute top-2 right-2">
        <button
          type="button"
          onClick={click}
          aria-pressed={on}
          aria-label={label}
          title={label}
          className={`grid size-10 place-items-center rounded-full border shadow-sm transition-colors ${on ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white/90 text-muted hover:text-brand-600"}`}
        >
          <Scale className="size-5" aria-hidden />
        </button>
        {note}
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={click} aria-pressed={on} className={buttonClass("secondary", "md", on ? "border-brand-500 bg-brand-50 text-brand-700" : "")}>
        <Scale className="size-4" aria-hidden /> {on ? t("compare.added") : t("compare.add")}
      </button>
      {on && list.length > 1 && (
        <Link to={compareHref(list)} className="text-sm font-medium text-brand-700 underline underline-offset-2">
          {t("compare.openN", { n: list.length })}
        </Link>
      )}
      {note}
    </>
  );
}
