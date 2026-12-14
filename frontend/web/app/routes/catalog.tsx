import { clsx } from "clsx";
import { ChevronDown, PackageSearch, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Form, useNavigation, useSubmit } from "react-router";

import { CategoryNav } from "~/components/CategoryNav";
import { CalcLink } from "~/components/calc/CalcLink";
import { CategoryTiles } from "~/components/CategoryTiles";
import { PromoBanner } from "~/components/PromoBanner";
import { Pagination } from "~/components/Pagination";
import { ProductCard } from "~/components/ProductCard";
import { Button, EmptyState, Input, PageTitle, SearchBox, Select, SuggestionNote } from "~/components/ui";
import { localizePath, makeT } from "~/i18n";
import { Link, useT } from "~/i18n/react";
import { openPath } from "~/lib/categories";
import { apiContext } from "~/lib/context.server";
import { pluralize } from "~/lib/format";
import { breadcrumbJsonLd } from "~/lib/seo";
import type { CategoryFacets, CategoryTile, ProductListItem, SearchPage } from "~/lib/types";
import { useRootData, type RootData } from "~/root";

import type { Route } from "./+types/catalog";

const PAGE_SIZE = 24;
const NO_FACETS: CategoryFacets = { tiles: [], brands: [], attributes: [] };
const SORTS = [
  { value: "", label: "catalog.sort.cheap" },
  { value: "-price", label: "catalog.sort.expensive" },
  { value: "new", label: "catalog.sort.new" },
  { value: "name", label: "catalog.sort.name" },
] as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const params = url.searchParams;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const filters = {
    category: params.get("category") ?? "",
    search: params.get("search") ?? "",
    ordering: params.get("ordering") ?? "",
    min_price: params.get("min_price") ?? "",
    max_price: params.get("max_price") ?? "",
    kind: params.get("category") ? (params.get("kind") ?? "") : "",
    brand: params.get("brand") ?? "",
  };
  const attrs = filters.category ? params.getAll("attr").filter(Boolean) : [];
  const { brand, ...rest } = filters;
  const query = new URLSearchParams(
    Object.entries({ ...rest, brand_name: brand, page, page_size: PAGE_SIZE }).map(([k, v]) => [
      k,
      String(v),
    ]),
  );
  attrs.forEach((a) => query.append("attr", a));
  const api = context.get(apiContext);
  const [data, facets] = await Promise.all([
    api.get<SearchPage<ProductListItem>>(`/products/?${query}`).catch((e): SearchPage<ProductListItem> => {
      // несуществующая страница / неверный фильтр — пустой результат, а не ошибка
      if (e?.status === 404 || e?.status === 400)
        return { count: 0, next: null, previous: null, results: [] };
      throw e;
    }),
    // карточки и фильтры — дополнение: не ответили — каталог работает без них
    filters.category
      ? api
          .get<CategoryFacets>(`/category/${encodeURIComponent(filters.category)}/facets/`, {
            query: { kind: filters.kind || undefined },
          })
          .catch(() => NO_FACETS)
      : NO_FACETS,
  ]);
  return { ...data, page, pages: Math.ceil(data.count / PAGE_SIZE), filters, attrs, facets };
}

/** Название выбранного вида («Лійки»); «Інше» заголовком не делаем */
function kindName(loaderData?: { filters: { kind: string }; facets: CategoryFacets }): string | undefined {
  const kind = loaderData?.filters.kind;
  return kind && kind !== "inshe"
    ? loaderData.facets.tiles.find((tile) => tile.slug === kind)?.name
    : undefined;
}

export function meta({ loaderData, matches }: Route.MetaArgs) {
  const root = matches[0]?.loaderData as RootData | undefined;
  const lang = root?.lang ?? "uk";
  const t = makeT(lang);
  const category = root?.categories?.find((c) => c.slug === loaderData?.filters.category);
  const kind = kindName(loaderData);
  const title = loaderData?.filters.search
    ? t("catalog.searchMeta", { query: loaderData.filters.search })
    : kind && category
      ? `${kind} — ${category.name}`
      : (category?.name ?? t("catalog.title"));
  // у каждой страницы списка — свой заголовок (иначе Google видит дубли «Змішувачі», «Змішувачі»…)
  const page = loaderData && loaderData.page > 1 ? ` — ${t("seo.page", { n: loaderData.page })}` : "";
  const description = t("catalog.metaDescription", { title });
  const origin = root?.publicUrl ?? "";
  return [
    { title: `${title}${page} — ${root?.siteName ?? ""}` },
    { name: "description", content: description },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    ...(category
      ? [
          {
            "script:ld+json": breadcrumbJsonLd([
              { name: t("seo.home"), url: `${origin}${localizePath(lang, "/")}` },
              { name: t("catalog.title"), url: `${origin}${localizePath(lang, "/catalog")}` },
              {
                name: category.name,
                url: `${origin}${localizePath(lang, `/catalog?category=${category.slug}`)}`,
              },
            ]),
          },
        ]
      : []),
  ];
}

export default function Catalog({ loaderData }: Route.ComponentProps) {
  const { results, count, page, pages, filters, attrs, facets } = loaderData;
  const root = useRootData();
  const categories = root?.categories ?? [];
  const t = useT();
  const submit = useSubmit();
  // на телефоне фильтры свёрнуты: сначала товары
  const [filtersOpen, setFiltersOpen] = useState(false);
  const chosen = [filters.search, filters.brand, filters.min_price || filters.max_price, ...attrs].filter(
    Boolean,
  ).length;
  const navigation = useNavigation();
  const loading = navigation.state === "loading" && navigation.location?.pathname === "/catalog";
  const category = categories.find((c) => c.slug === filters.category);

  /** Другая категория или вид — цена и сортировка остаются, поиск, бренд и характеристики сбрасываются */
  const categoryHref = (slug: string, kind = "") => {
    const { min_price, max_price, ordering } = filters;
    const query = new URLSearchParams(
      Object.entries({ category: slug, kind, min_price, max_price, ordering }).filter(([, value]) => value),
    );
    return query.size ? `/catalog?${query}` : "/catalog";
  };
  const tileHref = (tile: CategoryTile | null) =>
    tile?.type === "category" ? categoryHref(tile.slug) : categoryHref(filters.category, tile?.slug);

  // полоса скидки: в категории — её группа (или группа выше), во всём каталоге — все скидки
  const promos = root?.promos ?? [];
  const promoHere = filters.category
    ? promos.filter((p) => p.slug === filters.category || openPath(categories, filters.category).includes(p.slug))
    : filters.search
      ? []
      : promos;

  return (
    <div>
      {promoHere.length > 0 && (
        <div className="mb-4">
          <PromoBanner promos={promoHere} />
        </div>
      )}
      <PageTitle subtitle={`${count} ${pluralize(count, t("plural.product"))}`}>
        {filters.search
          ? t("catalog.searchTitle", { query: filters.search })
          : (kindName(loaderData) ?? category?.name ?? t("catalog.title"))}
      </PageTitle>

      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside className="space-y-4 self-start">
          <CategoryNav categories={categories} current={filters.category} href={categoryHref} />
          <Form
            key={`${filters.category}/${filters.kind}`}
            method="get"
            className="border-line rounded-2xl border bg-white p-2 lg:p-4"
            onChange={(e) => {
              // списки применяются сразу, текстовые поля — по Enter или кнопке
              if ((e.target as HTMLElement).tagName === "SELECT") {
                submit(e.currentTarget, { preventScrollReset: true, replace: true });
              }
            }}
          >
            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen(!filtersOpen)}
              className="flex min-h-11 w-full items-center gap-3 px-2 text-left font-semibold lg:hidden"
            >
              <SlidersHorizontal className="text-brand-600 size-5 shrink-0" aria-hidden />
              <span className="flex-1">
                {t("catalog.filters")}
                {chosen > 0 && <span className="text-brand-700"> ({chosen})</span>}
              </span>
              <ChevronDown
                className={clsx("size-4 shrink-0 transition-transform", filtersOpen && "rotate-180")}
                aria-hidden
              />
            </button>
            <p className="hidden items-center gap-2 font-semibold lg:flex">
              <SlidersHorizontal className="size-4" aria-hidden /> {t("catalog.filters")}
            </p>
            <div
              className={clsx("space-y-5 lg:mt-5 lg:block", filtersOpen ? "mt-2 block p-2 lg:p-0" : "hidden")}
            >
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">{t("catalog.search")}</span>
                <SearchBox
                  name="search"
                  defaultValue={filters.search}
                  placeholder={t("catalog.searchPlaceholder")}
                />
              </label>
              {filters.category && <input type="hidden" name="category" value={filters.category} />}
              {filters.kind && <input type="hidden" name="kind" value={filters.kind} />}
              {facets.brands.length > 1 && (
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">{t("catalog.brand")}</span>
                  <Select name="brand" defaultValue={filters.brand}>
                    <option value="">{t("catalog.any")}</option>
                    {facets.brands.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} ({b.count})
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              {facets.attributes.map((a) => (
                <label key={a.name} className="block space-y-1.5">
                  <span className="text-sm font-medium">{a.name}</span>
                  <Select name="attr" defaultValue={attrs.find((x) => x.startsWith(`${a.name}:`)) ?? ""}>
                    <option value="">{t("catalog.any")}</option>
                    {a.values.map((v) => (
                      <option key={v.value} value={`${a.name}:${v.value}`}>
                        {v.value} ({v.count})
                      </option>
                    ))}
                  </Select>
                </label>
              ))}
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">{t("catalog.price")}</legend>
                <div className="flex gap-2">
                  <Input
                    name="min_price"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder={t("catalog.priceFrom")}
                    defaultValue={filters.min_price}
                  />
                  <Input
                    name="max_price"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder={t("catalog.priceTo")}
                    defaultValue={filters.max_price}
                  />
                </div>
              </fieldset>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">{t("catalog.sort")}</span>
                <Select name="ordering" defaultValue={filters.ordering}>
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {t(s.label)}
                    </option>
                  ))}
                </Select>
              </label>
              <Button type="submit" variant="secondary" className="w-full">
                {t("common.show")}
              </Button>
              {(filters.search ||
                filters.category ||
                filters.brand ||
                filters.min_price ||
                filters.max_price) && (
                <Link to="/catalog" className="text-brand-600 block text-center text-sm hover:underline">
                  {t("catalog.reset")}
                </Link>
              )}
            </div>
          </Form>
        </aside>

        <section
          aria-busy={loading}
          className={loading ? "space-y-4 opacity-60 transition-opacity" : "space-y-4 transition-opacity"}
        >
          {loaderData.suggestion && (
            <SuggestionNote query={filters.search} suggestion={loaderData.suggestion} />
          )}
          {loaderData.did_you_mean && (
            <SuggestionNote
              query={filters.search}
              suggestion={loaderData.did_you_mean}
              href={`/catalog?search=${encodeURIComponent(loaderData.did_you_mean)}`}
            />
          )}
          {!filters.search && <CalcLink category={filters.category} />}
          {!filters.search && (
            <CategoryTiles key={filters.category} tiles={facets.tiles} kind={filters.kind} href={tileHref} />
          )}
          {results.length === 0 ? (
            <EmptyState icon={PackageSearch} title={t("catalog.empty.title")}>
              {t("catalog.empty.text")}
            </EmptyState>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
              {results.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
          <Pagination page={page} pages={pages} />
        </section>
      </div>
    </div>
  );
}
