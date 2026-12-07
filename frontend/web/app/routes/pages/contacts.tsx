import { Bot, Clock, Mail, MapPin, MessageCircle, Phone, Send } from "lucide-react";

import { CallbackForm } from "~/components/CallbackForm";
import { buttonClass, Card, PageTitle } from "~/components/ui";
import { tFromMatches } from "~/i18n";
import { useT } from "~/i18n/react";
import { viberLink } from "~/lib/format";
import { useRootData } from "~/root";

import type { Route } from "./+types/contacts";

export const meta: Route.MetaFunction = ({ matches }) => [{ title: tFromMatches(matches)("page.contacts.title") }];

export default function Contacts() {
  const s = useRootData()?.settings;
  const t = useT();
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle subtitle={s?.opening_hours || t("page.contacts.hours")}>{t("page.contacts.title")}</PageTitle>
      <Card className="space-y-3 p-5">
        {s?.pickup_address && (
          <p className="flex items-start gap-3">
            <MapPin className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
            <span>
              <span className="font-medium">{t("page.contacts.address")}:</span> {s.pickup_address}
              {s.google_business_url && (
                <>
                  {" · "}
                  <a href={s.google_business_url} target="_blank" rel="noreferrer" className="text-brand-700 underline">
                    {t("page.contacts.map")}
                  </a>
                </>
              )}
            </span>
          </p>
        )}
        {s?.opening_hours && (
          <p className="flex items-center gap-3">
            <Clock className="size-5 text-brand-600" aria-hidden /> {s.opening_hours}
          </p>
        )}
        {s?.phone && (
          <a href={`tel:${s.phone}`} className="flex items-center gap-3 text-lg font-medium">
            <Phone className="size-5 text-brand-600" aria-hidden /> {s.phone}
          </a>
        )}
        {s?.email && (
          <a href={`mailto:${s.email}`} className="flex items-center gap-3">
            <Mail className="size-5 text-brand-600" aria-hidden /> {s.email}
          </a>
        )}
        {s?.telegram && (
          <a href={s.telegram} target="_blank" rel="noreferrer" className="flex items-center gap-3">
            <Send className="size-5 text-brand-600" aria-hidden /> Telegram: {s.telegram.replace(/^https?:\/\/t\.me\/(?!\+)/, "@").replace(/^https?:\/\/t\.me\//, "")}
          </a>
        )}
        {s?.viber && (
          <a href={viberLink(s.viber)} className="flex items-center gap-3">
            <MessageCircle className="size-5 text-brand-600" aria-hidden /> Viber: {s.viber}
          </a>
        )}
        {!s && <p className="text-muted">{t("page.contacts.unavailable")}</p>}
      </Card>
      {s?.support_bot && (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="space-y-1">
            <h2 className="font-semibold">{t("page.contacts.botTitle")}</h2>
            <p className="text-sm text-muted">{t("page.contacts.botText")}</p>
          </div>
          <a href={s.support_bot} target="_blank" rel="noreferrer" className={buttonClass("primary")}>
            <Bot className="size-5" aria-hidden /> Telegram
          </a>
        </Card>
      )}
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("callback.title")}</h2>
        <CallbackForm />
      </Card>
    </div>
  );
}
