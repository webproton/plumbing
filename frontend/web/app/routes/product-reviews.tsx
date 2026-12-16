import { data } from "react-router";

import { langFromRequest, makeT } from "~/i18n";
import { ApiError } from "~/lib/api.server";
import { apiContext } from "~/lib/context.server";
import type { ReviewsPage } from "~/lib/types";

import type { Route } from "./+types/product-reviews";

/** Отзывы товара без страницы: «показать ещё» (GET) и новый отзыв (POST) — вызывает components/Reviews.tsx */
export async function loader({ params, context }: Route.LoaderArgs) {
  return context
    .get(apiContext)
    .get<ReviewsPage>(`/products/${encodeURIComponent(params.slug)}/reviews/`, { query: { page_size: 50 } });
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const t = makeT(langFromRequest(request));
  const form = await request.formData();
  const text = (key: string) => String(form.get(key) ?? "").trim();
  const rating = Number(text("rating"));
  if (!rating) return data({ ok: false, errors: { rating: t("review.needRating") } }, { status: 400 });
  if (!text("name")) return data({ ok: false, errors: { name: t("review.needName") } }, { status: 400 });
  try {
    await context.get(apiContext).post(`/products/${encodeURIComponent(params.slug)}/reviews/`, {
      rating,
      name: text("name"),
      text: text("text"),
      website: text("website"),
    });
    return { ok: true };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    const errors: Record<string, string> =
      e.status === 403 || e.status === 429 ? { form: t("callback.tooMany") } : { ...e.fieldErrors };
    return data({ ok: false, errors }, { status: 400 });
  }
}
