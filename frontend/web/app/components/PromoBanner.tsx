import { Percent } from "lucide-react";

import { Link, useT } from "~/i18n/react";
import type { Category } from "~/lib/types";

/** Скидка на группу товаров (кабинет → «Знижки») */
export interface Promo {
  slug: string;
  name: string;
  percent: number;
  until: string | null;
}

/** % скидки категории: своя или ближайшей группы выше (по parent-slug в дереве сайта) */
export function promoPercent(slug: string | undefined, categories: Category[], promos: Promo[]): number {
  const bySlug = new Map(promos.map((p) => [p.slug, p.percent]));
  const parents = new Map(categories.map((c) => [c.slug, c.parent ?? null]));
  const seen = new Set<string>();
  let cur: string | null | undefined = slug;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const p = bySlug.get(cur);
    if (p) return p;
    cur = parents.get(cur);
  }
  return 0;
}

function untilText(promos: Promo[]): string {
  const dates = promos.map((p) => p.until).filter((d): d is string => Boolean(d));
  if (!dates.length || dates.length !== promos.length) return "";
  const last = dates.sort().at(-1)!;
  const [, m, d] = last.split("-");
  return `${d}.${m}`;
}

/** Полоса «Знижка 5% на …»: promos — какие группы показать (на странице категории — только её) */
export function PromoBanner({ promos }: { promos: Promo[] }) {
  const t = useT();
  if (!promos.length) return null;
  const percents = [...new Set(promos.map((p) => p.percent))].sort((a, b) => b - a);
  const until = untilText(promos);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-gradient-to-r from-red-600 to-orange-500 px-4 py-3 text-white sm:px-5">
      <Percent className="size-5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 font-semibold">
        {percents.length === 1
          ? t("promo.banner", { n: percents[0] })
          : t("promo.bannerUpTo", { n: percents[0] })}{" "}
        {promos.map((p, i) => (
          <span key={p.slug}>
            {i > 0 && ", "}
            <Link to={`/catalog?category=${p.slug}`} className="underline-offset-2 hover:underline">
              {p.name.toLowerCase()}
              {percents.length > 1 && ` −${p.percent}%`}
            </Link>
          </span>
        ))}
      </p>
      {until && <span className="text-sm text-white/90">{t("promo.until", { date: until })}</span>}
    </div>
  );
}
