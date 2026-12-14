import { ArrowRight, ShieldCheck, Truck, Wrench } from "lucide-react";

import { CallbackForm } from "~/components/CallbackForm";
import { ProductCard } from "~/components/ProductCard";
import { PromoBanner } from "~/components/PromoBanner";
import { ButtonLink } from "~/components/ui";
import { makeT } from "~/i18n";
import { Link, useT } from "~/i18n/react";
import { apiContext } from "~/lib/context.server";
import { shopJsonLd } from "~/lib/seo";
import type { Popular, ProductListItem } from "~/lib/types";
import { thumb } from "~/lib/thumb";
import { useRootData, type RootData } from "~/root";

import type { Route } from "./+types/home";

export function meta({ matches, loaderData }: Route.MetaArgs) {
  const root = matches[0]?.loaderData as RootData | undefined;
  const t = makeT(root?.lang ?? "uk");
  // витрина клиента: «Вело-магазин — Велосипеди, запчастини…» вместо общих текстов о сантехнике
  const power = loaderData?.popular.tiles.some((tile) => tile.key === "generators");
  const title = root?.tagline
    ? `${root.siteName} — ${root.tagline}`
    : t(power ? "home.power.title" : "home.title", { site: root?.siteName ?? "" });
  const description = root?.tagline || t(power ? "home.power.description" : "site.description");
  return [
    { title },
    { name: "description", content: description },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    {
      "script:ld+json": shopJsonLd({
        origin: root?.publicUrl ?? "",
        name: root?.siteName ?? "",
        settings: root?.settings ?? null,
      }),
    },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [newProducts, popular] = await Promise.all([
    api.get<ProductListItem[]>("/new_products/").catch(() => [] as ProductListItem[]),
    api.get<Popular>("/popular/").catch((): Popular => ({ tiles: [], products: [] })),
  ]);
  return { newProducts, popular };
}

type Tile = Popular["tiles"][number];

/** Три плитки першого екрана; менші посилання — сусідні розділи. Порожній розділ API не віддає — його й не показуємо */
const GROUPS: {
  keys: Tile["key"][];
  links?: { query: string; label: "home.popular.mixers" | "home.popular.toilets" }[];
}[] = [
  { keys: ["boilers", "radiators"] },
  { keys: ["stations", "generators", "batteries"] },
  {
    keys: ["plumbing"],
    links: [
      { query: "category=santekhnika&search=змішувач", label: "home.popular.mixers" },
      { query: "category=unitazy-instaliatsii", label: "home.popular.toilets" },
    ],
  },
];

function PopularTiles({ tiles }: { tiles: Tile[] }) {
  const t = useT();
  const groups = GROUPS.map(({ keys, links = [] }) => {
    const [main, ...rest] = keys.flatMap((key) => tiles.filter((tile) => tile.key === key));
    const more = [
      ...rest.map((tile) => ({ query: tile.query, label: t(`home.popular.${tile.key}`) })),
      ...links.map((link) => ({ query: link.query, label: t(link.label) })),
    ];
    return { main, more };
  }).filter((group) => group.main);
  return (
    <section className="from-brand-700 to-brand-500 rounded-3xl bg-gradient-to-br p-4 sm:p-8">
      <h1 className="mb-4 px-1 text-2xl font-extrabold tracking-tight text-white sm:mb-6 sm:text-4xl">
        {t("home.popular.title")}
      </h1>
      <ul className="grid gap-3 sm:grid-cols-3 lg:gap-4">
        {groups.map(({ main, more }) => (
          <li
            key={main.key}
            className="flex items-center rounded-2xl bg-white p-3 sm:flex-col sm:items-stretch sm:p-5"
          >
            <Link to={`/catalog?${main.query}`} tabIndex={-1} aria-hidden className="shrink-0">
              <img src={thumb(main.photo, 400)} alt="" className="size-24 object-contain sm:h-52 sm:w-full" />
            </Link>
            <div className="min-w-0 flex-1 pl-4 sm:pt-4 sm:pl-0">
              <Link
                to={`/catalog?${main.query}`}
                className="text-ink hover:text-brand-700 flex items-center justify-between gap-2 text-lg font-bold sm:text-xl"
              >
                {t(`home.popular.${main.key}`)}
                <ArrowRight className="text-brand-600 size-5 shrink-0" aria-hidden />
              </Link>
              <p className="flex flex-wrap gap-x-4">
                {more.map((link) => (
                  <Link
                    key={link.query}
                    to={`/catalog?${link.query}`}
                    className="text-brand-600 py-1 text-sm hover:underline"
                  >
                    {link.label}
                  </Link>
                ))}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const root = useRootData();
  const t = useT();
  const categories = root?.navCategories ?? [];
  const { popular } = loaderData;
  return (
    <div className="space-y-12">
      {root?.promos && root.promos.length > 0 && (
        <div className="-mb-6">
          <PromoBanner promos={root.promos} />
        </div>
      )}
      {popular.tiles.length > 0 ? (
        <PopularTiles tiles={popular.tiles} />
      ) : (
        <section className="from-brand-700 to-brand-500 overflow-hidden rounded-3xl bg-gradient-to-br px-6 py-12 text-white sm:px-12 sm:py-16">
          <div className="max-w-2xl space-y-5">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
              {root?.storefront ? root.siteName : t("home.hero.title")}
            </h1>
            <p className="text-lg text-white/85">{root?.tagline || t("home.hero.text")}</p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink to="/catalog" size="lg" variant="secondary">
                {t("common.toCatalog")} <ArrowRight className="size-5" />
              </ButtonLink>
            </div>
            <div className="max-w-lg rounded-2xl bg-white/10 p-4 backdrop-blur">
              <p className="mb-2 text-sm text-white/85">{t("home.hero.callback")}</p>
              <div className="text-ink [&_.text-success]:text-white">
                <CallbackForm />
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          { icon: ShieldCheck, title: t("home.usp.stock.title"), text: t("home.usp.stock.text") },
          { icon: Truck, title: t("home.usp.delivery.title"), text: t("home.usp.delivery.text") },
          { icon: Wrench, title: t("home.usp.help.title"), text: t("home.usp.help.text") },
        ].map(({ icon: Icon, title, text }) => (
          <div key={title} className="border-line flex gap-4 rounded-2xl border bg-white p-5">
            <Icon className="text-brand-600 size-8 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">{title}</p>
              <p className="text-muted text-sm">{text}</p>
            </div>
          </div>
        ))}
      </section>

      {popular.products.length > 0 && (
        <section>
          <h2 className="mb-4 text-xl font-bold">{t("home.popular.products")}</h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {popular.products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {categories.length > 0 && (
        <section>
          <h2 className="mb-4 text-xl font-bold">{t("home.categories")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {categories.map((c) => (
              <Link
                key={c.id}
                to={`/catalog?category=${c.slug}`}
                className="border-line hover:border-brand-500 hover:text-brand-700 flex flex-col items-center gap-2 rounded-2xl border bg-white p-4 text-center text-sm font-medium"
              >
                {c.photo && (
                  <img src={thumb(c.photo, 160)} alt="" className="h-16 object-contain" loading="lazy" />
                )}
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {loaderData.newProducts.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-bold">{t("home.new")}</h2>
            <Link to="/catalog?ordering=new" className="text-brand-600 text-sm font-medium hover:underline">
              {t("home.seeAll")}
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {loaderData.newProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {popular.tiles.length > 0 && (
        <section className="border-line flex flex-col gap-4 rounded-2xl border bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
          <p className="font-semibold">{t("home.hero.callback")}</p>
          <div className="lg:w-lg">
            <CallbackForm />
          </div>
        </section>
      )}
    </div>
  );
}
