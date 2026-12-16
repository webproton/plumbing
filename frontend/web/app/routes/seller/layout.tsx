import {
  ArrowLeftRight,
  BarChart3,
  Camera,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Package,
  Percent,
  PackageSearch,
  Rss,
  Scale,
  ScanBarcode,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Star,
  Truck,
  Warehouse,
} from "lucide-react";
import { createContext, data, Form, Outlet, useRouteLoaderData, useSearchParams } from "react-router";

import { SearchBox } from "~/components/ui";
import { tFromMatches, type TKey } from "~/i18n";
import { Link, NavLink, useLocalPath, useT } from "~/i18n/react";
import { requireSeller } from "~/lib/seller.server";
import type { WarehouseMe } from "~/lib/types";

import type { Route } from "./+types/layout";

export const meta: Route.MetaFunction = ({ matches }) => [{ title: tFromMatches(matches)("wh.title") }];

const sellerContext = createContext<WarehouseMe>();

/**
 * Роль проверяется ДО загрузчиков вложенных страниц (иначе они параллельно получают 403 от API
 * и показывают ошибку сервера). Ответ 403 показывает корневая ErrorBoundary (root.tsx):
 * ошибка из middleware поднимается к границе выше маршрута.
 */
export const middleware: Route.MiddlewareFunction[] = [
  async ({ request, context }) => {
    const api = requireSeller(request, context);
    const me = await api.get<WarehouseMe>("/warehouse/me/");
    if (!me.is_staff_user) throw data({ pending: me.seller_pending }, { status: 403 });
    context.set(sellerContext, me);
  },
];

export function loader({ context }: Route.LoaderArgs) {
  return { me: context.get(sellerContext) };
}

/** Данные кабинета (роль, склады продавца) для вложенных страниц */
export function useSellerMe(): WarehouseMe {
  const data = useRouteLoaderData<typeof loader>("routes/seller/layout");
  if (!data) throw new Error("useSellerMe used outside of /seller");
  return data.me;
}

const NAV: { to: string; label: TKey; icon: typeof Warehouse; end?: boolean }[] = [
  { to: "/seller", label: "wh.nav.overview", icon: LayoutDashboard, end: true },
  { to: "/seller/orders", label: "ord.nav", icon: ShoppingBag },
  { to: "/seller/stats", label: "st.nav", icon: BarChart3 },
  { to: "/seller/products", label: "prod.nav", icon: Package },
  { to: "/seller/discounts", label: "disc.nav", icon: Percent },
  { to: "/seller/reviews", label: "rev.nav", icon: Star },
  { to: "/seller/stock", label: "wh.nav.stock", icon: PackageSearch },
  { to: "/seller/purchase", label: "pur.nav", icon: ShoppingCart },
  { to: "/seller/documents", label: "wh.nav.documents", icon: FileText },
  { to: "/seller/operations", label: "wh.nav.operations", icon: ArrowLeftRight },
  { to: "/seller/scanner", label: "wh.nav.scanner", icon: ScanBarcode },
  { to: "/seller/movements", label: "wh.nav.movements", icon: ClipboardList },
  { to: "/seller/warehouses", label: "wh.nav.warehouses", icon: Building2 },
  { to: "/seller/suppliers", label: "wh.nav.suppliers", icon: Truck },
  { to: "/seller/prices", label: "pr.nav", icon: Scale },
  { to: "/seller/import", label: "imp.nav", icon: FileSpreadsheet },
  { to: "/seller/sources", label: "src.nav", icon: Rss },
  { to: "/seller/help", label: "help.nav", icon: LifeBuoy },
];

const ADMIN_NAV = { to: "/seller/settings", label: "set.nav" as TKey, icon: Settings, end: false };

export default function SellerLayout({ loaderData }: Route.ComponentProps) {
  const { me } = loaderData;
  const t = useT();
  const local = useLocalPath();
  const [params] = useSearchParams();

  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-700" : "hover:bg-brand-50"}`;

  return (
    // minmax(0,1fr): на телефоне длинное меню не растягивает колонку — оно прокручивается внутри
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <aside className="border-line self-start rounded-2xl border bg-white p-3 lg:sticky lg:top-24">
        <p className="truncate px-3 pb-2 text-sm font-semibold">{me.seller?.shop_name ?? t("wh.admin")}</p>
        {/* поиск по всему кабинету: свои товары и все загруженные источники товаров — с любой страницы */}
        <Form method="get" action={local("/seller/search")} className="flex items-center gap-1.5 px-1 pb-3">
          <SearchBox
            key={params.get("q") ?? ""}
            name="q"
            defaultValue={params.get("q") ?? ""}
            placeholder={t("search.cabinet.short")}
            aria-label={t("search.cabinet.title")}
            compact
            className="min-w-0 flex-1"
          />
          <Link
            to="/seller/search?camera=1"
            aria-label={t("search.camera")}
            title={t("search.camera")}
            className="border-brand-500 text-brand-600 hover:bg-brand-50 grid size-11 shrink-0 place-items-center rounded-full border-2"
          >
            <Camera className="size-5" aria-hidden />
          </Link>
        </Form>
        <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label={t("wh.title")}>
          {(me.is_superuser ? [...NAV, ADMIN_NAV] : NAV).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={link}>
              <Icon className="size-4 shrink-0" aria-hidden /> {t(label)}
            </NavLink>
          ))}
        </nav>
      </aside>
      <section className="min-w-0">
        <Outlet />
      </section>
    </div>
  );
}
