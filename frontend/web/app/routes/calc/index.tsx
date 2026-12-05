import { BatteryCharging } from "lucide-react";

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

/** Все калькуляторы магазина; новые добавляются сюда по мере готовности */
export default function Calculators() {
  const tx = TEXT[useLang()];
  return (
    <div className="max-w-3xl">
      <PageTitle subtitle={tx.hubLead}>{tx.hubTitle}</PageTitle>
      <Link
        to="/calculators/backup-power"
        className="group flex items-start gap-4 rounded-[var(--radius-card)] border border-line bg-white p-5 hover:border-brand-500"
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#262c3f] text-[#ffe48a]">
          <BatteryCharging className="size-6" aria-hidden />
        </span>
        <span className="space-y-1">
          <span className="block text-lg font-semibold group-hover:text-brand-700">{tx.hubCard}</span>
          <span className="block text-muted">{tx.hubCardText}</span>
          <span className="block pt-1 text-sm font-medium text-brand-700">{tx.hubOpen}</span>
        </span>
      </Link>
      <p className="mt-6 text-sm text-muted">{tx.hubNext}</p>
    </div>
  );
}
