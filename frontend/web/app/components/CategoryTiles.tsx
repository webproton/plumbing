import { clsx } from "clsx";
import { ChevronDown, Package } from "lucide-react";
import { useState } from "react";

import { Link, useT } from "~/i18n/react";
import { thumb } from "~/lib/thumb";
import type { CategoryTile } from "~/lib/types";

const FIRST = 8;

type Props = { tiles: CategoryTile[]; kind: string; href: (tile: CategoryTile | null) => string };

/** Карточки над товарами: подкатегории раздела или виды товаров («Лійки», «Тримачі»). Повторный клик снимает выбор. */
export function CategoryTiles({ tiles, kind, href }: Props) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (!tiles.length) return null;
  // выбранный вид виден всегда, даже если он дальше первых
  const shown = all ? tiles : tiles.filter((tile, i) => i < FIRST || tile.slug === kind);

  return (
    <nav aria-label={t("catalog.kinds")} className="space-y-2">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        {shown.map((tile) => {
          const on = tile.type === "kind" && tile.slug === kind;
          const other = tile.slug === "inshe" || tile.slug.endsWith("-inshe");
          return (
            <li key={tile.slug}>
              <Link
                to={href(on ? null : tile)}
                preventScrollReset
                aria-current={on ? "true" : undefined}
                className={clsx(
                  "flex h-full min-h-16 items-center gap-3 rounded-2xl border p-2",
                  on
                    ? "border-brand-600 bg-brand-50 text-brand-700"
                    : "border-line hover:border-brand-500 bg-white",
                )}
              >
                <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">
                  {tile.photo ? (
                    <img
                      src={thumb(tile.photo, 160)}
                      alt=""
                      loading="lazy"
                      className="size-full object-contain"
                    />
                  ) : (
                    <Package className="text-muted size-5" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 text-sm leading-tight">
                  <span className="block font-medium break-words">
                    {other ? t("catalog.other") : tile.name}
                  </span>
                  <span className="text-muted text-xs">{tile.count}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {tiles.length > FIRST && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="text-brand-700 inline-flex min-h-10 items-center gap-1 text-sm font-medium"
        >
          {all ? t("catalog.kindsLess") : t("catalog.kindsAll", { n: tiles.length })}
          <ChevronDown className={clsx("size-4 transition-transform", all && "rotate-180")} aria-hidden />
        </button>
      )}
    </nav>
  );
}
