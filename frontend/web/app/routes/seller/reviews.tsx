import { Check, EyeOff, Reply, Star, Trash2 } from "lucide-react";
import { data, useFetcher, useSearchParams } from "react-router";

import { Pagination } from "~/components/Pagination";
import { Stars } from "~/components/Stars";
import { Alert, Button, Card, EmptyState, PageTitle, Textarea } from "~/components/ui";
import { tFromMatches, type TKey } from "~/i18n";
import { Link, useLang, useT } from "~/i18n/react";
import { ApiError } from "~/lib/api.server";
import { formatDateTime } from "~/lib/format";
import { pageOf, pagesOf, requireSeller } from "~/lib/seller.server";
import type { ManageReview, Paginated, ReviewStatus } from "~/lib/types";

import type { Route } from "./+types/reviews";

const PER_PAGE = 10;
const TABS: { status: ReviewStatus; label: TKey }[] = [
  { status: "pending", label: "rev.pending" },
  { status: "approved", label: "rev.approved" },
  { status: "rejected", label: "rev.rejected" },
];
const statusOf = (value: string | null): ReviewStatus => TABS.find((tab) => tab.status === value)?.status ?? "pending";

export const meta: Route.MetaFunction = ({ matches }) => [{ title: tFromMatches(matches)("rev.nav") }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const api = requireSeller(request, context);
  const status = statusOf(new URL(request.url).searchParams.get("status"));
  const page = pageOf(request);
  type Reviews = Paginated<ManageReview> & { counts: Record<ReviewStatus, number> };
  const load = (n: number) =>
    api.get<Reviews>("/manage/reviews/", { query: { status, page: n, page_size: PER_PAGE } });
  const reviews = await load(page).catch((e: unknown) => {
    // подтвердили последний отзыв на последней странице — её больше нет
    if (e instanceof ApiError && e.status === 404 && page > 1) return load(1);
    throw e;
  });
  return { reviews, status, page, pages: pagesOf(reviews, PER_PAGE) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const api = requireSeller(request, context);
  const form = await request.formData();
  const path = `/manage/reviews/${Number(form.get("id"))}/`;
  const intent = form.get("intent");
  try {
    if (intent === "delete") await api.delete(path);
    else if (intent === "reply") await api.patch(path, { reply: String(form.get("reply") ?? "").trim() });
    else await api.patch(path, { status: statusOf(String(intent)), reply: String(form.get("reply") ?? "").trim() });
    return { ok: true };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return data({ ok: false }, { status: 400 });
  }
}

export default function SellerReviews({ loaderData }: Route.ComponentProps) {
  const { reviews, status, page, pages } = loaderData;
  const t = useT();
  const [, setParams] = useSearchParams();
  return (
    <div className="max-w-3xl space-y-5">
      <PageTitle subtitle={t("rev.subtitle")}>{t("rev.nav")}</PageTitle>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("rev.nav")}>
        {TABS.map((tab) => (
          <Button
            key={tab.status}
            type="button"
            size="sm"
            variant={tab.status === status ? "primary" : "secondary"}
            aria-pressed={tab.status === status}
            onClick={() => setParams({ status: tab.status })}
          >
            {t(tab.label)} · {reviews.counts[tab.status]}
          </Button>
        ))}
      </div>
      {reviews.results.length ? (
        <ul className="space-y-3">
          {reviews.results.map((r) => (
            <ReviewCard key={r.id} review={r} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={Star} title={t("rev.empty")} />
      )}
      <Pagination page={page} pages={pages} />
    </div>
  );
}

function ReviewCard({ review: r }: { review: ManageReview }) {
  const t = useT();
  const lang = useLang();
  const fetcher = useFetcher<{ ok: boolean }>();
  const busy = fetcher.state !== "idle";
  return (
    <li>
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{r.name}</span>
          <Stars value={r.rating} />
          {r.bought && <span className="text-success text-xs font-medium">{t("review.bought")}</span>}
          <time dateTime={r.created} className="text-muted ml-auto text-sm">{formatDateTime(r.created, lang)}</time>
        </div>
        <Link to={`/product/${r.product_slug}`} className="text-brand-700 block text-sm hover:underline">{r.product_name}</Link>
        {r.text ? <p className="break-words whitespace-pre-line">{r.text}</p> : <p className="text-muted text-sm">{t("rev.noText")}</p>}
        <fetcher.Form method="post" className="space-y-3">
          <input type="hidden" name="id" value={r.id} />
          <Textarea
            key={r.reply}
            name="reply"
            defaultValue={r.reply}
            maxLength={2000}
            placeholder={t("rev.replyPlaceholder")}
            aria-label={t("rev.reply")}
            className="min-h-16"
          />
          <div className="flex flex-wrap gap-2">
            {r.status !== "approved" && (
              <Button type="submit" name="intent" value="approved" size="sm" disabled={busy}>
                <Check className="size-4" aria-hidden /> {t("rev.approve")}
              </Button>
            )}
            {r.status === "approved" && (
              <Button type="submit" name="intent" value="reply" size="sm" disabled={busy}>
                <Reply className="size-4" aria-hidden /> {t("rev.saveReply")}
              </Button>
            )}
            {r.status !== "rejected" && (
              <Button type="submit" name="intent" value="rejected" size="sm" variant="secondary" disabled={busy}>
                <EyeOff className="size-4" aria-hidden /> {t(r.status === "approved" ? "rev.hide" : "rev.reject")}
              </Button>
            )}
            {r.status === "rejected" && (
              <Button
                type="submit"
                name="intent"
                value="delete"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={(e) => {
                  if (!window.confirm(t("rev.deleteConfirm"))) e.preventDefault();
                }}
              >
                <Trash2 className="size-4" aria-hidden /> {t("rev.delete")}
              </Button>
            )}
          </div>
          {fetcher.data?.ok === false && <Alert tone="danger">{t("error.generic")}</Alert>}
        </fetcher.Form>
      </Card>
    </li>
  );
}
