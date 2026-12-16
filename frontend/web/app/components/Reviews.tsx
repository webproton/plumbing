import { MessageSquarePlus, Store } from "lucide-react";
import { useState } from "react";
import { useFetcher } from "react-router";

import { useLang, useLocalPath, useT } from "~/i18n/react";
import { formatDate } from "~/lib/format";
import type { ReviewsPage } from "~/lib/types";

import { formatRating, Stars, StarsInput } from "./Stars";
import { Alert, Button, Field, Input, Textarea } from "./ui";

/** Отзывы под товаром: средняя оценка, сколько каких звёзд, список и форма (на сайте — после подтверждения) */
export function Reviews({ slug, first, userName }: { slug: string; first: ReviewsPage; userName?: string }) {
  const t = useT();
  const lang = useLang();
  const local = useLocalPath();
  const more = useFetcher<ReviewsPage>();
  const [open, setOpen] = useState(false);
  const shown = more.data ?? first;
  const rating = Number(first.rating ?? 0);

  return (
    <section id="reviews" className="max-w-3xl scroll-mt-24 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">
          {t("review.title")} {first.count > 0 && <span className="text-muted">{first.count}</span>}
        </h2>
        {!open && (
          <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
            <MessageSquarePlus className="size-4" aria-hidden /> {t("review.write")}
          </Button>
        )}
      </div>

      {open && <ReviewForm slug={slug} userName={userName} />}

      {first.count > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-2xl border border-line bg-white p-5">
            <div className="text-center">
              <p className="mb-2 text-4xl leading-none font-bold">{formatRating(rating)}</p>
              <Stars value={rating} className="size-5" />
            </div>
            <dl className="min-w-48 flex-1 space-y-1 text-sm">
              {[5, 4, 3, 2, 1].map((n) => {
                const count = first.stars[String(n)] ?? 0;
                return (
                  <div key={n} className="flex items-center gap-3">
                    <dt className="w-3 text-muted">{n}</dt>
                    <dd className="flex flex-1 items-center gap-3">
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                        <span className="block h-full rounded-full bg-warning" style={{ width: `${(count / first.count) * 100}%` }} />
                      </span>
                      <span className="w-6 text-right text-muted">{count}</span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
          <ul className="space-y-3">
            {shown.results.map((r) => (
              <li key={r.id} className="space-y-2 rounded-2xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold">{r.name}</span>
                  <Stars value={r.rating} />
                  {r.bought && <span className="text-xs font-medium text-success">{t("review.bought")}</span>}
                  <time dateTime={r.created} className="ml-auto text-sm text-muted">{formatDate(r.created, lang)}</time>
                </div>
                {r.text && <p className="leading-relaxed break-words whitespace-pre-line">{r.text}</p>}
                {r.reply && (
                  <div className="rounded-xl bg-brand-50 p-3 text-sm">
                    <p className="mb-1 flex items-center gap-1.5 font-semibold text-brand-700">
                      <Store className="size-4" aria-hidden /> {t("review.shopReply")}
                    </p>
                    <p className="break-words whitespace-pre-line">{r.reply}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {shown.count > shown.results.length && shown.results.length < 50 && (
            <more.Form method="get" action={local(`/product/${slug}/reviews`)}>
              <Button type="submit" variant="secondary" loading={more.state !== "idle"}>{t("review.more")}</Button>
            </more.Form>
          )}
        </>
      ) : (
        !open && <p className="text-muted">{t("review.empty")}</p>
      )}
    </section>
  );
}

function ReviewForm({ slug, userName }: { slug: string; userName?: string }) {
  const t = useT();
  const local = useLocalPath();
  const fetcher = useFetcher<{ ok: boolean; errors?: Record<string, string> }>();
  if (fetcher.data?.ok) return <Alert tone="success">{t("review.thanks")}</Alert>;
  const errors = fetcher.data?.errors ?? {};
  return (
    <fetcher.Form
      method="post"
      action={local(`/product/${slug}/reviews`)}
      className="space-y-4 rounded-2xl border border-line bg-white p-5"
    >
      <StarsInput name="rating" error={errors.rating} />
      <Field label={t("review.name")} error={errors.name}>
        {(props) => <Input {...props} name="name" defaultValue={userName} maxLength={60} autoComplete="given-name" required />}
      </Field>
      <Field label={t("review.text")} error={errors.text}>
        {(props) => <Textarea {...props} name="text" maxLength={2000} placeholder={t("review.textPlaceholder")} />}
      </Field>
      {/* ловушка для роботов: человек это поле не видит */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {errors.form && <Alert tone="danger">{errors.form}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={fetcher.state !== "idle"}>{t("review.send")}</Button>
        <p className="text-sm text-muted">{t("review.moderation")}</p>
      </div>
    </fetcher.Form>
  );
}
