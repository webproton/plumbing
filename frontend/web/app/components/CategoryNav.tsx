import { clsx } from "clsx";
import {
  Bath,
  BatteryCharging,
  BedDouble,
  Bike,
  Bolt,
  ChevronDown,
  Cog,
  Disc3,
  Drill,
  Droplets,
  Ellipsis,
  Filter,
  Flame,
  Hammer,
  Heater,
  LayoutGrid,
  Package,
  Plug,
  ShieldCheck,
  ShowerHead,
  Sofa,
  Thermometer,
  Utensils,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { Link, useT } from "~/i18n/react";
import { categoryTree, openPath, type CategoryNode } from "~/lib/categories";
import type { Category } from "~/lib/types";

/** Иконки направлений и разделов (slug — из products/catalog/taxonomy.py) */
const ICONS: Record<string, LucideIcon> = {
  "santekhnika-ta-opalennia": Droplets,
  santekhnika: Bath,
  vodopostachannia: ShowerHead,
  "kotly-opalennia": Flame,
  opalennia: Thermometer,
  vodonahrivachi: Heater,
  "filtry-dlia-vody": Filter,
  "elektryka-i-zhyvlennia": Zap,
  "rezervne-zhyvlennia": BatteryCharging,
  elektryka: Plug,
  instrument: Drill,
  elektroinstrument: Drill,
  "ruchnyi-instrument": Hammer,
  vytratni: Disc3,
  mebli: Sofa,
  "m-yaki-mebli": Sofa,
  spalnia: BedDouble,
  "kukhnia-vitalnia": Utensils,
  "velosypedy-i-sport": Bike,
  velosypedy: Bike,
  "velo-ekipiruvannia": ShieldCheck,
  "velo-zapchastyny": Cog,
  "velo-servis": Wrench,
  kriplennia: Bolt,
};

type Props = { categories: Category[]; current: string; href: (slug: string) => string };

/** Категории каталога: направления с иконками, внутри — разделы и категории. Открыта ветка выбранной. */
export function CategoryNav({ categories, current, href }: Props) {
  const t = useT();
  const tree = categoryTree(categories);
  const [mobileOpen, setMobileOpen] = useState(false);
  const active = categories.find((c) => c.slug === current);

  return (
    <nav aria-label={t("catalog.category")} className="border-line rounded-2xl border bg-white p-2">
      <button
        type="button"
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen(!mobileOpen)}
        className="flex min-h-11 w-full items-center gap-3 px-2 text-left font-semibold lg:hidden"
      >
        <LayoutGrid className="text-brand-600 size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{active?.name ?? t("catalog.allCategories")}</span>
        <ChevronDown
          className={clsx("size-4 shrink-0 transition-transform", mobileOpen && "rotate-180")}
          aria-hidden
        />
      </button>
      <div className={clsx("lg:block", mobileOpen ? "mt-1 block" : "hidden")}>
        <Link
          to={href("")}
          preventScrollReset
          onClick={() => setMobileOpen(false)}
          aria-current={current ? undefined : "page"}
          className="hover:bg-surface aria-[current=page]:bg-brand-50 aria-[current=page]:text-brand-700 flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm font-semibold"
        >
          <IconTile icon={LayoutGrid} on={!current} />
          {t("catalog.allCategories")}
        </Link>
        {/* key: выбрали другую категорию — раскрыта её ветка */}
        <Branch
          key={current}
          nodes={tree}
          current={current}
          open={openPath(categories, current)}
          href={href}
          onPick={() => setMobileOpen(false)}
        />
      </div>
    </nav>
  );
}

function IconTile({ icon: Icon, on }: { icon: LucideIcon; on: boolean }) {
  return (
    <span
      className={clsx(
        "grid size-8 shrink-0 place-items-center rounded-lg",
        on ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700",
      )}
    >
      <Icon className="size-4.5" aria-hidden />
    </span>
  );
}

type BranchProps = {
  nodes: CategoryNode[];
  current: string;
  open: string[];
  href: Props["href"];
  onPick: () => void;
  level?: number;
};

function Branch({ nodes, current, open, href, onPick, level = 0 }: BranchProps) {
  const t = useT();
  // на одном уровне раскрыта одна ветка — список не растягивается на весь экран
  const [opened, setOpened] = useState(nodes.find((n) => open.includes(n.slug))?.slug ?? "");

  return (
    <ul
      className={clsx(
        level === 1 && "mb-1 ml-2 space-y-0.5",
        level === 2 && "border-line mb-1 ml-4 border-l pl-2",
      )}
    >
      {nodes.map((node) => {
        const isOpen = opened === node.slug;
        const isCurrent = current === node.slug;
        const other = node.slug.endsWith("-inshe");
        const Icon = ICONS[node.slug] ?? (other ? Ellipsis : Package);
        return (
          <li key={node.slug}>
            <div
              className={clsx(
                "flex items-center rounded-xl",
                isCurrent ? "bg-brand-50 text-brand-700" : "hover:bg-surface",
              )}
            >
              <Link
                to={href(node.slug)}
                preventScrollReset
                onClick={onPick}
                aria-current={isCurrent ? "page" : undefined}
                className={clsx(
                  "flex min-w-0 flex-1 items-center gap-3 px-2 text-sm leading-snug",
                  level === 0 && "min-h-11 py-1.5 font-semibold",
                  level === 1 && "min-h-10 py-1 font-medium",
                  level === 2 && "min-h-9 py-1",
                  level === 2 && !isCurrent && "text-muted hover:text-ink",
                  isCurrent && "font-semibold",
                )}
              >
                {level === 0 && <IconTile icon={Icon} on={open.includes(node.slug)} />}
                {level === 1 && <Icon className="text-brand-600 size-4.5 shrink-0" aria-hidden />}
                <span>{other ? t("catalog.other") : node.name}</span>
              </Link>
              {node.children.length > 0 && (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={t("catalog.subcategories", { name: node.name })}
                  onClick={() => setOpened(isOpen ? "" : node.slug)}
                  className="text-muted hover:text-ink grid size-10 shrink-0 place-items-center rounded-xl"
                >
                  <ChevronDown
                    className={clsx("size-4 transition-transform", isOpen && "rotate-180")}
                    aria-hidden
                  />
                </button>
              )}
            </div>
            {isOpen && node.children.length > 0 && (
              <Branch
                nodes={node.children}
                current={current}
                open={open}
                href={href}
                onPick={onPick}
                level={Math.min(level + 1, 2)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
