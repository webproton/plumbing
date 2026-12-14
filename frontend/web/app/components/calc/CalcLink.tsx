import { Calculator } from "lucide-react";

import { Link, useLang } from "~/i18n/react";
import { TEXT } from "~/lib/calc/backupPower.content";

/** Раздел каталога → калькулятор, который подбирает товары из него */
const CALCULATORS: Record<string, { to: string; title: "hubCard" | "hubHeat" | "hubRad" | "hubPump" | "hubFloor" | "hubGarden" }> = {
  "zariadni-stantsii": { to: "/calculators/backup-power", title: "hubCard" },
  "invertory-dbzh": { to: "/calculators/backup-power", title: "hubCard" },
  "kotly-opalennia": { to: "/calculators/heating", title: "hubHeat" },
  kotly: { to: "/calculators/heating", title: "hubHeat" },
  "kotly-gazovi": { to: "/calculators/heating", title: "hubHeat" },
  "kotly-elektrychni": { to: "/calculators/heating", title: "hubHeat" },
  "kotly-tverdopalyvni": { to: "/calculators/heating", title: "hubHeat" },
  "rozshyriuvalni-baky": { to: "/calculators/heating", title: "hubHeat" },
  radiatory: { to: "/calculators/radiators", title: "hubRad" },
  nasosy: { to: "/calculators/pump", title: "hubPump" },
  "tepla-pidloha": { to: "/calculators/warm-floor", title: "hubFloor" },
  kolektory: { to: "/calculators/warm-floor", title: "hubFloor" },
  "krapelnyi-polyv": { to: "/calculators/garden", title: "hubGarden" },
  "shlanhy-dlia-polyvu": { to: "/calculators/garden", title: "hubGarden" },
  "zroshuvachi-pistolety": { to: "/calculators/garden", title: "hubGarden" },
  "sad-gorod-polyv": { to: "/calculators/garden", title: "hubGarden" },
};

export function CalcLink({ category }: { category: string }) {
  const tx = TEXT[useLang()];
  const calc = CALCULATORS[category];
  if (!calc) return null;
  return (
    <Link
      to={calc.to}
      className="mb-4 flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-white px-4 py-3 hover:border-ink"
    >
      <Calculator className="size-5 shrink-0 text-brand-600" aria-hidden />
      <span>
        <span className="font-medium">{tx[calc.title]}:</span> <span className="text-brand-700">{tx.hubLink}</span>
      </span>
    </Link>
  );
}
