import { Heart, Menu, Phone, Scale, Search, ShoppingCart, User, Warehouse } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Form, Link as RawLink, useLocation } from "react-router";

import { LANG_LABEL, LANGS, localizePath, stripLang } from "~/i18n";
import { Link, NavLink, useLang, useLocalPath, useT } from "~/i18n/react";
import { compareHref, useCompare } from "~/lib/compare";
import type { Category } from "~/lib/types";

import { promoPercent, type Promo } from "./PromoBanner";

export interface HeaderProps {
  siteName: string;
  /** свой магазин (не витрина клиента): знак «дім із краплею» и подпись под названием */
  ownBrand?: boolean;
  user: { email: string; name: string; staff?: boolean } | null;
  cartCount: number;
  categories: Category[];
  /** то, что ищут чаще всего (генераторы, станции, котлы) — первыми в меню телефона */
  quick?: Category[];
  /** скидки на группы: «−5%» у быстрых ссылок и в списке категорий */
  promos?: Promo[];
  phone: string | null;
}

export function Header({
  siteName,
  ownBrand = false,
  user,
  cartCount,
  categories,
  quick = [],
  promos = [],
  phone,
}: HeaderProps) {
  const off = (c: Category) => promoPercent(c.slug, [...categories, ...quick], promos);
  const compare = useCompare();
  const t = useT();
  const local = useLocalPath();
  const { pathname, search } = useLocation();
  const menu = useRef<HTMLDetailsElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  // строка поиска открыта на этой странице; перешли на другую — закрылась сама
  const here = pathname + search;
  const [searchAt, setSearchAt] = useState<string | null>(null);
  const searchOpen = searchAt === here;
  const closeMenu = () => menu.current?.removeAttribute("open");

  // перешли на другую страницу — меню закрывается само
  useEffect(() => {
    closeMenu();
  }, [here]);

  // нажали мимо меню — закрыть (на телефоне не нужно искать пустое место)
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) closeMenu();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  const toggleSearch = () => {
    // фокус — в том же нажатии, иначе телефон не покажет клавиатуру
    flushSync(() => setSearchAt(searchOpen ? null : here));
    if (!searchOpen) searchInput.current?.focus();
  };

  const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? "text-brand-600" : "hover:text-brand-600");
  return (
    <>
    <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:gap-6">
        <details ref={menu} className="relative lg:hidden">
          <summary className="grid size-10 cursor-pointer list-none place-items-center rounded-xl hover:bg-brand-50" aria-label={t("nav.menu")}>
            <Menu className="size-5" />
          </summary>
          <nav
            className="absolute top-12 left-0 max-h-[calc(100dvh-5rem)] w-72 overflow-y-auto rounded-xl border border-line bg-white p-2 shadow-xl"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("a")) closeMenu();
            }}
          >
            {quick.length > 0 && (
              <>
                <div className="grid grid-cols-2 gap-1.5 p-1">
                  {quick.map((c) => (
                    <Link
                      key={c.id}
                      to={`/catalog?category=${c.slug}`}
                      className="rounded-lg bg-brand-50 px-3 py-2 text-sm leading-tight font-semibold text-brand-700 hover:bg-brand-100"
                    >
                      {c.name}
                      {off(c) > 0 && <span className="ml-1 text-danger">−{off(c)}%</span>}
                    </Link>
                  ))}
                </div>
                <hr className="my-2 border-line" />
              </>
            )}
            <MobileLink to="/catalog">{t("nav.allCatalog")}</MobileLink>
            {categories.map((c) => (
              <MobileLink key={c.id} to={`/catalog?category=${c.slug}`}>
                {c.name}
                {off(c) > 0 && <span className="ml-1 font-semibold text-danger">−{off(c)}%</span>}
              </MobileLink>
            ))}
            <hr className="my-2 border-line" />
            <MobileLink to="/calculators">{t("nav.calculators")}</MobileLink>
            <MobileLink to="/delivery">{t("nav.deliveryPayment")}</MobileLink>
            <MobileLink to="/contacts">{t("nav.contacts")}</MobileLink>
            <div className="px-3 py-2 sm:hidden">
              <LanguageSwitcher />
            </div>
          </nav>
        </details>

        {/* длинное название витрины клиента на телефоне обрезается, а не ломает шапку */}
        {ownBrand ? (
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2.5 sm:flex-none" aria-label={siteName}>
            <HouseDrop className="size-9 shrink-0 text-brand-600" />
            <span className="min-w-0 leading-none">
              <span className="block truncate text-xl font-extrabold tracking-[-0.03em] text-ink">{siteName}</span>
              {/* с телефоном девизу нет места: шапка не помещалась на ноутбуке */}
              {!phone && <span className="mt-1 hidden truncate text-xs text-muted lg:block">{t("site.tagline")}</span>}
            </span>
          </Link>
        ) : (
          <Link
            to="/"
            title={siteName}
            className="min-w-0 flex-1 truncate text-lg font-extrabold tracking-tight text-brand-700 sm:flex-none sm:text-xl"
          >
            {siteName}
          </Link>
        )}

        <nav className="hidden items-center gap-5 text-sm font-medium lg:flex">
          <NavLink to="/catalog" className={navClass}>{t("nav.catalog")}</NavLink>
          <NavLink to="/calculators" className={navClass}>{t("nav.calculators")}</NavLink>
          <NavLink to="/delivery" className={navClass}>{t("nav.delivery")}</NavLink>
          <NavLink to="/contacts" className={navClass}>{t("nav.contacts")}</NavLink>
        </nav>

        <Form method="get" action={local("/catalog")} role="search" className="relative ml-auto hidden flex-1 sm:block md:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            name="search"
            type="search"
            placeholder={t("nav.searchPlaceholder")}
            aria-label={t("nav.searchLabel")}
            className="h-10 w-full rounded-xl border border-line bg-surface pr-3 pl-9 text-sm focus:border-brand-500 focus:outline-none"
          />
        </Form>

        <div className="ml-auto flex items-center gap-1 sm:ml-0">
          {phone && (
            <a
              href={`tel:${phone}`}
              aria-label={phone}
              className="hidden items-center gap-2 px-2 text-sm font-medium whitespace-nowrap lg:flex"
            >
              <Phone className="size-4 text-brand-600" aria-hidden />
              <span className="hidden xl:inline">{phone}</span>
            </a>
          )}
          <button
            type="button"
            onClick={toggleSearch}
            aria-label={t("nav.search")}
            aria-expanded={searchOpen}
            title={t("nav.search")}
            className="relative grid size-9 place-items-center rounded-xl hover:bg-brand-50 aria-expanded:bg-brand-50 sm:hidden"
          >
            <Search className="size-5" />
          </button>
          {user?.staff && (
            <IconLink to="/seller" label={t("wh.title")}>
              <Warehouse className="size-5" />
            </IconLink>
          )}
          {user && (
            <IconLink to="/wishlist" label={t("nav.wishlist")}>
              <Heart className="size-5" />
            </IconLink>
          )}
          {compare.length > 0 && (
            <IconLink to={compareHref(compare)} label={t("compare.openN", { n: compare.length })} className="hidden sm:grid">
              <Scale className="size-5" />
              <span className="absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-xs font-semibold text-white">
                {compare.length}
              </span>
            </IconLink>
          )}
          <IconLink to={user ? "/account" : "/login"} label={user ? t("nav.account") : t("nav.login")}>
            <User className="size-5" />
          </IconLink>
          <IconLink to="/cart" label={t("nav.cart", { count: cartCount })}>
            <ShoppingCart className="size-5" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-xs font-semibold text-white">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </IconLink>
          <LanguageSwitcher className="hidden sm:flex" />
        </div>
      </div>
      {/* поиск на телефоне — строкой под шапкой, сразу с клавиатурой */}
      <Form
        method="get"
        action={local("/catalog")}
        role="search"
        className={`border-t border-line px-4 py-2 sm:hidden ${searchOpen ? "block" : "hidden"}`}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            ref={searchInput}
            name="search"
            type="search"
            enterKeyHint="search"
            placeholder={t("nav.searchPlaceholder")}
            aria-label={t("nav.searchLabel")}
            className="h-11 w-full rounded-xl border border-line bg-surface pr-3 pl-9 text-base focus:border-brand-500 focus:outline-none"
          />
        </div>
      </Form>
    </header>
      {/* на телефоне значку в шапке нет места — плашка внизу; на калькуляторах внизу своя панель */}
      {compare.length > 0 && !/^\/(compare|calculators|seller)(\/|$)/.test(stripLang(pathname)) && (
        <Link
          to={compareHref(compare)}
          className="fixed bottom-4 left-1/2 z-20 flex h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-brand-600 px-5 text-sm font-semibold whitespace-nowrap text-white shadow-lg sm:hidden"
        >
          <Scale className="size-5" aria-hidden /> {t("compare.openN", { n: compare.length })}
        </Link>
      )}
    </>
  );
}

/** UA | RU — та же страница на другом языке */
function LanguageSwitcher({ className = "flex" }: { className?: string }) {
  const lang = useLang();
  const t = useT();
  const { pathname, search } = useLocation();
  const base = stripLang(pathname);
  return (
    <nav aria-label={t("common.language")} className={`ml-1 w-fit rounded-xl border border-line p-0.5 text-xs font-semibold ${className}`}>
      {LANGS.map((l) => (
        <RawLink
          key={l}
          to={localizePath(l, base) + search}
          hrefLang={l}
          aria-current={l === lang ? "true" : undefined}
          className={`rounded-lg px-2 py-1 ${l === lang ? "bg-brand-600 text-white" : "text-muted hover:text-ink"}`}
        >
          {LANG_LABEL[l]}
        </RawLink>
      ))}
    </nav>
  );
}

function IconLink({ to, label, className = "", children }: { to: string; label: string; className?: string; children: React.ReactNode }) {
  return (
    <Link to={to} aria-label={label} title={label} className={`relative grid size-9 place-items-center rounded-xl hover:bg-brand-50 sm:size-10 ${className}`}>
      {children}
    </Link>
  );
}

function MobileLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="block rounded-lg px-3 py-2 text-sm hover:bg-brand-50">
      {children}
    </Link>
  );
}

/** Знак PumpHouse: контур дома, внутри капля — вода в доме (насосы, сантехника), без лишних деталей */
function HouseDrop({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden fill="none">
      <path
        d="M4.5 16.5 18 5l13.5 11.5V30a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 30z"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M18 13.5c3 3.6 4.6 6.2 4.6 8.4a4.6 4.6 0 0 1-9.2 0c0-2.2 1.6-4.8 4.6-8.4z" fill="currentColor" />
    </svg>
  );
}
