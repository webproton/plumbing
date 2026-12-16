import { ImageOff, Scale, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { AddToCartButton } from "~/components/AddToCartButton";
import { Price } from "~/components/Price";
import { Stars } from "~/components/Stars";
import { Badge, Button, ButtonLink, EmptyState, PageTitle } from "~/components/ui";
import { tFromMatches } from "~/i18n";
import { Link, useLocalPath, useT } from "~/i18n/react";
import { ApiError } from "~/lib/api.server";
import { availabilityOf } from "~/lib/availability";
import { cleanSlugs, compareHref, compareRows, setCompare, useCompare } from "~/lib/compare";
import { apiContext } from "~/lib/context.server";
import { thumb } from "~/lib/thumb";
import type { ProductDetail } from "~/lib/types";

import type { Route } from "./+types/compare";

export const meta: Route.MetaFunction = ({ matches }) => [{ title: tFromMatches(matches)("compare.title") }];

/** Товары берём из адреса (?p=a,b,c) — ссылкой на сравнение можно поделиться */
export async function loader({ request, context }: Route.LoaderArgs) {
  const slugs = cleanSlugs((new URL(request.url).searchParams.get("p") ?? "").split(","));
  const api = context.get(apiContext);
  const products = await Promise.all(
    slugs.map((slug) =>
      api.get<ProductDetail>(`/products/${slug}/`).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null; // товар сняли с продажи
        throw e;
      }),
    ),
  );
  return { products: products.filter((p) => p !== null) };
}

export default function Compare({ loaderData }: Route.ComponentProps) {
  const { products } = loaderData;
  const t = useT();
  const local = useLocalPath();
  const navigate = useNavigate();
  const saved = useCompare();
  const [onlyDiff, setOnlyDiff] = useState(false);

  // открыли /compare без списка — подставляем выбранное в этом браузере. Один раз: во время перехода
  // navigate и local меняются, без отметки эффект прерывал бы сам себя и слал запросы бесконечно
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || products.length || !saved.length || window.location.search) return;
    filled.current = true;
    void navigate(local(compareHref(saved)), { replace: true });
  }, [products.length, saved, navigate, local]);

  const remove = (slug: string) => {
    const left = products.map((p) => p.slug).filter((s) => s !== slug);
    setCompare(saved.filter((s) => s !== slug));
    void navigate(local(compareHref(left)), { replace: true, preventScrollReset: true });
  };
  const clear = () => {
    setCompare([]);
    void navigate(local("/compare"), { replace: true });
  };

  if (!products.length) {
    return (
      <EmptyState icon={Scale} title={t("compare.empty.title")}>
        <p className="mb-4">{t("compare.empty.text")}</p>
        <ButtonLink to="/catalog">{t("common.toCatalog")}</ButtonLink>
      </EmptyState>
    );
  }
  const rows = compareRows(products, { brand: t("product.spec.brand") });
  const visible = onlyDiff ? rows.filter((r) => !r.same) : rows;
  const head = "sticky left-0 z-10 w-24 min-w-24 wrap-anywhere bg-white p-3 text-left align-top text-sm font-normal text-muted sm:w-52 sm:min-w-52";
  const cell = "min-w-40 border-l border-line p-3 align-top text-sm sm:min-w-52";

  return (
    <div>
      <PageTitle>{t("compare.title")}</PageTitle>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        {products.length > 1 && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} className="size-5 accent-brand-600" />
            {t("compare.onlyDiff")}
          </label>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={clear}>{t("compare.clear")}</Button>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <td className={head} />
              {products.map((p) => {
                const v = p.variants[0];
                const image = v?.photo ?? p.photo;
                return (
                  <th key={p.id} scope="col" className={`${cell} relative text-left font-normal`}>
                    <button
                      type="button"
                      onClick={() => remove(p.slug)}
                      aria-label={t("compare.removeNamed", { name: p.name })}
                      className="absolute top-1 right-1 grid size-10 place-items-center rounded-full text-muted hover:text-danger"
                    >
                      <X className="size-5" aria-hidden />
                    </button>
                    <Link to={`/product/${p.slug}`} className="block space-y-2 font-medium hover:text-brand-600">
                      {image ? (
                        <img src={thumb(image, 400)} alt="" className="h-32 w-full object-contain" />
                      ) : (
                        <ImageOff className="my-11 size-10 text-muted" aria-hidden />
                      )}
                      <span className="block">{p.name}</span>
                    </Link>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            <tr>
              <th scope="row" className={head}>{t("compare.price")}</th>
              {products.map((p) => {
                const v = p.variants[0];
                const out = availabilityOf(v) === "out";
                return (
                  <td key={p.id} className={`${cell} space-y-2`}>
                    <Price value={v?.price ?? null} original={v?.original_price} />
                    <Badge tone={out ? "muted" : "success"}>{t(out ? "product.outOfStock" : "product.inStock")}</Badge>
                    {v && (
                      <AddToCartButton
                        productId={p.id}
                        variantId={v.id}
                        disabled={out}
                        size="sm"
                        className="w-full"
                        track={{ id: v.id, name: p.name, price: Number(v.price ?? 0) }}
                      />
                    )}
                  </td>
                );
              })}
            </tr>
            {products.some((p) => p.reviews_count) && (
              <tr>
                <th scope="row" className={head}>{t("review.title")}</th>
                {products.map((p) => (
                  <td key={p.id} className={cell}>
                    {p.reviews_count ? <><Stars value={Number(p.rating)} /> <span className="text-muted">{p.reviews_count}</span></> : "—"}
                  </td>
                ))}
              </tr>
            )}
            {visible.map((row) => (
              <tr key={row.name} className={row.same ? "" : "bg-brand-50/40"}>
                <th scope="row" className={head}>{row.name}</th>
                {row.values.map((value, i) => (
                  <td key={products[i].id} className={`${cell} break-words`}>{value || "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="mt-4 text-muted">{t("compare.noSpecs")}</p>}
    </div>
  );
}
