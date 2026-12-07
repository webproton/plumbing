// Общее для страниц-калькуляторов: SEO-разметка, формат чисел и подборка товаров (облегчённая — без описаний).
import { DEFAULT_LANG, localizePath, type Lang } from "~/i18n";
import type { Api } from "~/lib/api.server";
import { breadcrumbJsonLd } from "~/lib/seo";
import type { ProductListItem, SearchPage, Variant } from "~/lib/types";
import type { RootData } from "~/root";

export interface CalcText {
  metaTitle: string;
  metaDescription: string;
  crumb: string;
  title: string;
  lead: string;
  templates: string;
  leadTitle: string;
  leadText: string;
  leadButton: string;
  leadThanks: string;
  methodTitle: string;
  method: string[];
  disclaimer: string;
  faqTitle: string;
  faq: [string, string][];
}

/** <title>, описание, FAQ и хлебные крошки одной страницы калькулятора */
export function calcMeta(text: Record<Lang, CalcText>, path: string, root: RootData | undefined) {
  const lang = (root?.lang as Lang) ?? DEFAULT_LANG;
  const tx = text[lang];
  const origin = root?.publicUrl ?? "";
  return [
    { title: `${tx.metaTitle} — ${root?.siteName ?? ""}` },
    { name: "description", content: tx.metaDescription },
    { property: "og:title", content: tx.metaTitle },
    { property: "og:description", content: tx.metaDescription },
    { property: "og:type", content: "website" },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: tx.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      },
    },
    {
      "script:ld+json": breadcrumbJsonLd([
        { name: tx.crumb, url: `${origin}${localizePath(lang, "/calculators")}` },
        { name: tx.title, url: `${origin}${localizePath(lang, path)}` },
      ]),
    },
  ];
}

export function numberFormat(lang: Lang) {
  return (n: number, digits = 0) =>
    new Intl.NumberFormat(lang === "ru" ? "ru-UA" : "uk-UA", { maximumFractionDigits: digits }).format(n);
}

/** Товар с характеристиками, которые нужны калькулятору (разобраны на сервере из названия и характеристик) */
export type Spec<T> = T & { product: ProductListItem };

/** Учебные товары демо-витрин: их нет на складе, в комплект не предлагаем */
const isDemo = (p: ProductListItem) => /^DEMO-/.test(p.first_variant?.code ?? "");

/** До 100 товаров раздела. Каталог недоступен — калькулятор всё равно считает, просто без товаров */
export function calcProducts(api: Api, query: Record<string, string>): Promise<ProductListItem[]> {
  return api
    .get<SearchPage<ProductListItem>>("/products/", { query: { ...query, page_size: 100 } })
    .then((p) => p.results.filter((item) => !isDemo(item)))
    .catch(() => []);
}

/** Оставляет в товаре только то, что показывает карточка: описания и характеристики весят сотни килобайт */
export function slim(p: ProductListItem): ProductListItem {
  const v = p.first_variant;
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: null,
    category_id: p.category_id,
    price: p.price,
    photo: p.photo,
    first_variant: v && ({
      id: v.id,
      price: v.price,
      original_price: v.original_price,
      discount: v.discount,
      in_stock: v.in_stock,
      available_qty: v.available_qty,
      on_order: v.on_order,
      orderable_qty: v.orderable_qty,
      photo: v.photo,
    } as Variant),
  };
}

/** Разбирает товары и оставляет те, где характеристики нашлись и товар можно купить */
export function withSpecs<T>(items: ProductListItem[], parse: (p: ProductListItem) => T | null): Spec<T>[] {
  return items.flatMap((p) => {
    const spec = p.first_variant && (p.first_variant.in_stock || p.first_variant.on_order) ? parse(p) : null;
    return spec ? [{ ...spec, product: slim(p) }] : [];
  });
}

export const priceOf = (p: ProductListItem) => Number(p.first_variant?.price ?? p.price ?? 0);

/** Самый дешёвый из подходящих */
export function cheapest<T>(items: Spec<T>[], fits: (item: Spec<T>) => boolean): Spec<T> | undefined {
  return items.filter(fits).sort((a, b) => priceOf(a.product) - priceOf(b.product))[0];
}

/** Число из текста: «12,5», «1.5» → 12.5 */
export const toNumber = (s: string | number | boolean | null | undefined): number | null => {
  const m = /\d+(?:[.,]\d+)?/.exec(String(s ?? ""));
  return m ? Number(m[0].replace(",", ".")) : null;
};
