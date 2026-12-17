import { Hourglass, Lock, SearchX, ServerCrash } from "lucide-react";
import { useEffect } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useNavigation,
  useRevalidator,
  useRouteLoaderData,
} from "react-router";

import type { Route } from "./+types/root";
import "./app.css";
import { AnalyticsHead, usePageViews } from "./components/Analytics";
import { DemoBar } from "./components/DemoBar";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { Button, ButtonLink, EmptyState } from "./components/ui";
import { LANGS, langFromRequest, localizePath, stripLang } from "./i18n";
import { useT } from "./i18n/react";
import { cartCount, getCart } from "./lib/cart.server";
import { config, originFor } from "./lib/config.server";
import { apiContext, sessionMiddleware } from "./lib/context.server";
import { canonicalSearch, robotsFor } from "./lib/seo";
import { sessionContext } from "./lib/session.server";
import type { Promo } from "./components/PromoBanner";
import { brandStyle, navCategories, storefrontTagline, treeOrder } from "./lib/storefront";
import type { Category, SiteSettings, Storefront } from "./lib/types";

export const middleware: Route.MiddlewareFunction[] = [sessionMiddleware];

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Inter:wght@400..800&display=swap",
  },
];

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const session = context.get(sessionContext);
  const [cart, categories, settings, current, promos] = await Promise.all([
    safe(getCart(api, session), null),
    // только категории с товарами (на витрине клиента — только его направления)
    safe(api.shared<Category[]>("/category/", { nonempty: 1 }), [] as Category[]),
    safe(api.shared<SiteSettings>("/callback/site-settings/"), null),
    safe(api.shared<{ storefront: Storefront | null }>("/storefronts/current/"), { storefront: null }),
    // скидки на группы (кабинет → «Знижки»): полоса над товарами и «−5%» в меню
    safe(api.shared<Promo[]>("/promos/"), [] as Promo[]),
  ]);
  const storefront = current.storefront;
  const lang = langFromRequest(request);
  return {
    lang,
    siteName: storefront?.name || config.siteName,
    storefront,
    // сотрудник открыл витрину ссылкой ?store=… — сайт её запомнил (cookie), и «Каталог» показывает только её товары.
    // Полоса «Вітрина … · До всього магазину» — только сотрудникам: покупатели витрины клиента (bpump из бота) её не видят
    storeByLink: Boolean(
      storefront && !storefront.domain && session.get("store") && session.get("user")?.staff,
    ),
    tagline: storefrontTagline(storefront, lang),
    navCategories: navCategories(categories, storefront),
    publicUrl: originFor(storefront?.domain),
    noindex: config.noindex,
    user: session.get("user") ?? null,
    cartCount: cartCount(cart),
    categories: treeOrder(categories),
    promos,
    settings,
  };
}

export type RootData = Awaited<ReturnType<typeof loader>>;

/** Что ищут чаще всего (зима, отключения света) — первыми в меню телефона; на витрине без этих разделов — пусто */
const QUICK = ["heneratory", "zariadni-stantsii", "rezervne-zhyvlennia", "kotly-opalennia"];

function quickCategories(categories: Category[]): Category[] {
  return QUICK.map((slug) => categories.find((c) => c.slug === slug)).filter((c): c is Category => Boolean(c));
}

export function useRootData() {
  return useRouteLoaderData<typeof loader>("root");
}

export function Layout({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<typeof loader>("root");
  const { pathname, search } = useLocation();
  const lang = data?.lang ?? "uk";
  const base = stripLang(pathname);
  const origin = data?.publicUrl ?? "";
  // canonical и hreflang — без сортировки/фильтров/варианта; служебные страницы и поиск по сайту — noindex
  const robots = robotsFor(base, search, data?.noindex);
  const query = canonicalSearch(base, search);
  const canonical = `${origin}${localizePath(lang, base)}${query}`;
  const verification = data?.settings?.google_site_verification;
  return (
    <html lang={lang} style={brandStyle(data?.storefront?.brand_color)}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content={data?.storefront?.brand_color || "#1d6fa5"} />
        <Meta />
        {robots ? (
          <meta name="robots" content={robots} />
        ) : (
          <>
            <link rel="canonical" href={canonical} />
            {LANGS.map((l) => (
              <link key={l} rel="alternate" hrefLang={l} href={`${origin}${localizePath(l, base)}${query}`} />
            ))}
            <link rel="alternate" hrefLang="x-default" href={`${origin}${base}${query}`} />
          </>
        )}
        <meta property="og:site_name" content={data?.siteName ?? "PumpHouse"} />
        <meta property="og:locale" content={lang === "ru" ? "ru_UA" : "uk_UA"} />
        <meta property="og:url" content={canonical} />
        <meta name="twitter:card" content="summary_large_image" />
        {verification && <meta name="google-site-verification" content={verification} />}
        <Links />
        <AnalyticsHead settings={data?.settings ?? null} />
      </head>
      <body className="flex min-h-dvh flex-col">
        {data?.storefront && (data.storefront.is_demo || data.storeByLink) && (
          <DemoBar name={data.storefront.name} demo={data.storefront.is_demo} />
        )}
        <Header
          siteName={data?.siteName ?? "PumpHouse"}
          ownBrand={!data?.storefront}
          user={data?.user ?? null}
          cartCount={data?.cartCount ?? 0}
          categories={data?.navCategories ?? []}
          quick={quickCategories(data?.categories ?? [])}
          promos={data?.promos ?? []}
          phone={data?.settings?.phone ?? null}
        />
        <NavigationProgress />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-8">{children}</main>
        <Footer
          siteName={data?.siteName ?? "PumpHouse"}
          tagline={data?.tagline}
          settings={data?.settings ?? null}
        />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

/** Тонкая полоска загрузки при переходах между страницами */
function NavigationProgress() {
  const navigation = useNavigation();
  return (
    <div
      aria-hidden
      className={`bg-brand-500 fixed inset-x-0 top-0 z-50 h-0.5 transition-opacity duration-300 ${
        navigation.state === "idle" ? "opacity-0" : "animate-pulse opacity-100"
      }`}
    />
  );
}

export default function App() {
  usePageViews();
  return <Outlet />;
}

/** Слишком много страниц за минуту: ждём, сколько просит сервер, и открываем страницу сами */
export function TooManyRequests({ error, retryAfter }: { error: unknown; retryAfter: number }) {
  const t = useT();
  const { revalidate, state } = useRevalidator();
  useEffect(() => {
    const timer = setTimeout(() => void revalidate(), Math.min(60, Math.max(2, retryAfter)) * 1000);
    return () => clearTimeout(timer);
    // error — новый объект при каждом отказе: если снова отказ, ждём ещё раз
  }, [error, retryAfter, revalidate]);
  return (
    <EmptyState icon={Hourglass} title={t("error.busy.title")}>
      <title>{t("error.busy.title")}</title>
      <p className="mb-4" role="status">
        {t("error.busy.text")}
      </p>
      <Button onClick={() => void revalidate()} disabled={state !== "idle"}>
        {t("error.busy.retry")}
      </Button>
    </EmptyState>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const t = useT();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <EmptyState icon={SearchX} title={t("error.notFound.title")}>
        <p className="mb-4">{t("error.notFound.text")}</p>
        <ButtonLink to="/catalog">{t("common.toCatalog")}</ButtonLink>
      </EmptyState>
    );
  }
  if (isRouteErrorResponse(error) && error.status === 403) {
    // кабинет склада: нет роли продавца (или заявка ещё на одобрении)
    const pending = Boolean((error.data as { pending?: boolean } | null)?.pending);
    return (
      <EmptyState icon={Lock} title={t(pending ? "wh.pending.title" : "wh.noAccess.title")}>
        {t(pending ? "wh.pending.text" : "wh.noAccess.text")}
      </EmptyState>
    );
  }
  if (isRouteErrorResponse(error) && error.status === 429) {
    const retryAfter = Number((error.data as { retryAfter?: number } | null)?.retryAfter) || 10;
    return <TooManyRequests error={error} retryAfter={retryAfter} />;
  }
  return (
    <EmptyState icon={ServerCrash} title={t("error.server.title")}>
      <p className="mb-4">{t("error.server.text")}</p>
      {import.meta.env.DEV && error instanceof Error && (
        <pre className="bg-surface mb-4 max-w-full overflow-x-auto rounded-lg p-3 text-left text-xs">
          {error.stack}
        </pre>
      )}
      <ButtonLink to="/">{t("common.toHome")}</ButtonLink>
    </EmptyState>
  );
}
