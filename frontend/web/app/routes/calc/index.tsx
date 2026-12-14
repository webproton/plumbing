import { BatteryCharging, Droplets, Flame, Heater, Sprout, Waves } from "lucide-react";

import { PageTitle } from "~/components/ui";
import { DEFAULT_LANG, type Lang } from "~/i18n";
import { Link, useLang } from "~/i18n/react";
import { TEXT } from "~/lib/calc/backupPower.content";
import type { RootData } from "~/root";

import type { Route } from "./+types/index";

export function meta({ matches }: Route.MetaArgs) {
  const root = matches[0]?.loaderData as RootData | undefined;
  const tx = TEXT[(root?.lang as Lang) ?? DEFAULT_LANG];
  return [
    { title: `${tx.hubTitle} — ${root?.siteName ?? ""}` },
    { name: "description", content: tx.hubMeta },
    { property: "og:title", content: tx.hubTitle },
    { property: "og:description", content: tx.hubMeta },
  ];
}

const CARDS = [
  { to: "/calculators/backup-power", icon: BatteryCharging, title: "hubCard", text: "hubCardText", bg: "#262c3f", fg: "#ffe48a" },
  { to: "/calculators/heating", icon: Flame, title: "hubHeat", text: "hubHeatText", bg: "#fff1e6", fg: "#ea580c" },
  { to: "/calculators/radiators", icon: Heater, title: "hubRad", text: "hubRadText", bg: "#fdeaea", fg: "#dc2626" },
  { to: "/calculators/pump", icon: Droplets, title: "hubPump", text: "hubPumpText", bg: "#e3f3fc", fg: "#0284c7" },
  { to: "/calculators/warm-floor", icon: Waves, title: "hubFloor", text: "hubFloorText", bg: "#fdf3d7", fg: "#b45309" },
  { to: "/calculators/garden", icon: Sprout, title: "hubGarden", text: "hubGardenText", bg: "#e7f8ec", fg: "#15803d" },
] as const;

/** Все калькуляторы магазина; новые добавляются сюда по мере готовности */
export default function Calculators() {
  const tx = TEXT[useLang()];
  return (
    <div className="max-w-4xl">
      <PageTitle subtitle={tx.hubLead}>{tx.hubTitle}</PageTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        {CARDS.map(({ to, icon: Icon, title, text, bg, fg }) => (
          <Link
            key={to}
            to={to}
            className="group flex items-start gap-4 rounded-[var(--radius-card)] border border-line bg-white p-5 hover:border-ink"
          >
            <span className="grid size-12 shrink-0 place-items-center rounded-xl" style={{ background: bg, color: fg }}>
              <Icon className="size-6" aria-hidden />
            </span>
            <span className="space-y-1">
              <span className="block text-lg font-semibold">{tx[title]}</span>
              <span className="block text-muted">{tx[text]}</span>
              <span className="block pt-1 text-sm font-medium text-brand-700">{tx.hubOpen}</span>
            </span>
          </Link>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted">{tx.hubNext}</p>
    </div>
  );
}
