import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { AddToCartButton } from "~/components/AddToCartButton";
import { CallbackForm } from "~/components/CallbackForm";
import { ProductCard } from "~/components/ProductCard";
import { Price } from "~/components/Price";
import { Link } from "~/i18n/react";
import type { CalcText } from "~/lib/calc/page";
import { priceOf } from "~/lib/calc/page";
import { thumb } from "~/lib/thumb";
import type { ProductListItem } from "~/lib/types";

/** Каркас калькулятора: заголовок и шаблоны сверху, «как считаем» и вопросы снизу, строка с ответом на телефоне */
export function CalcShell({
  tx,
  templates,
  active,
  onTemplate,
  answer,
  answerLabel,
  bad,
  children,
}: {
  tx: CalcText;
  templates: { id: string; name: string }[];
  active: string | null;
  onTemplate: (id: string) => void;
  /** короткий ответ для строки внизу экрана телефона */
  answer?: string;
  answerLabel?: string;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="pb-20 lg:pb-0">
      <nav className="mb-3 text-sm text-muted" aria-label={tx.crumb}>
        <Link to="/calculators" className="hover:text-ink">
          {tx.crumb}
        </Link>
      </nav>
      <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">{tx.title}</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">{tx.lead}</p>
      <div
        className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
        role="group"
        aria-label={tx.templates}
      >
        {templates.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            aria-pressed={active === tpl.id}
            onClick={() => onTemplate(tpl.id)}
            className="shrink-0 rounded-full border border-line bg-white px-4 py-2 text-sm font-medium hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
          >
            {tpl.name}
          </button>
        ))}
      </div>

      {children}

      <div className="mt-14 grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="how" className="max-w-prose">
          <h2 id="how" className="mb-4 text-xl font-semibold">
            {tx.methodTitle}
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            {tx.method.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted">{tx.disclaimer}</p>
        </section>
        <section aria-labelledby="faq" className="max-w-prose">
          <h2 id="faq" className="mb-4 text-xl font-semibold">
            {tx.faqTitle}
          </h2>
          <div className="divide-y divide-line border-y border-line">
            {tx.faq.map(([q, a]) => (
              <details key={q} className="py-3">
                <summary className="cursor-pointer font-medium marker:text-muted">{q}</summary>
                <p className="mt-2 text-muted">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>

      {answer && (
        <a
          href="#answer"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-white/95 px-4 py-3 backdrop-blur lg:hidden"
        >
          <span className={`truncate font-semibold tabular-nums ${bad ? "text-danger" : ""}`}>{answer}</span>
          <span className="shrink-0 text-sm font-medium text-brand-700">{answerLabel}</span>
        </a>
      )}
    </div>
  );
}

/** Панель: слева рисунок с ползунками, справа ответ, который не уезжает при прокрутке */
export function CalcBoard({ label, controls, scene, answer }: { label: string; scene: ReactNode; controls: ReactNode; answer: ReactNode }) {
  return (
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-white" aria-label={label}>
        {scene}
        <div className="grid gap-x-8 gap-y-5 border-t border-line p-5 sm:grid-cols-2">{controls}</div>
      </section>
      <aside id="answer" className="scroll-mt-20 space-y-4 lg:sticky lg:top-20" aria-live="polite">
        {answer}
      </aside>
    </div>
  );
}

/** Главная цифра ответа */
export function Answer({ label, value, unit, bad, children }: { label: string; value: ReactNode; unit?: string; bad?: boolean; children?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] bg-ink p-5 text-white">
      <p className="text-sm text-white/70">{label}</p>
      <p className={`text-5xl font-bold tracking-tight tabular-nums ${bad ? "text-[#ffb4a8]" : ""}`}>
        {value}
        {unit && <span className="ml-2 text-2xl font-semibold">{unit}</span>}
      </p>
      <div className="mt-3 space-y-2 text-sm text-white/80">{children}</div>
    </div>
  );
}

export function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export function Warn({ text }: { text: string }) {
  return (
    <p className="flex gap-2 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <span>{text}</span>
    </p>
  );
}

export function KitSlot({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-muted">{label}</p>
      {children}
    </div>
  );
}

/** Комплект из каталога: что, сколько штук и сумма строки; кнопка кладёт в корзину сразу нужное количество */
export function KitList({
  title,
  text,
  items,
  total,
  links,
}: {
  title: string;
  text: string;
  items: { label: string; product: ProductListItem; quantity: number; unit: string }[];
  total: string;
  links: { to: string; label: string }[];
}) {
  const sum = items.reduce((s, i) => s + priceOf(i.product) * i.quantity, 0);
  return (
    <section className="mt-10" aria-labelledby="kit">
      <h2 id="kit" className="text-xl font-semibold">
        {title}
      </h2>
      <p className="mt-1 mb-4 max-w-prose text-muted">{text}</p>
      {items.length > 0 && (
        <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-white">
          {items.map(({ label, product, quantity, unit }) => {
            const variant = product.first_variant;
            const image = variant?.photo ?? product.photo;
            return (
              <li key={label} className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 p-4 sm:grid-cols-[4rem_minmax(0,1fr)_8rem_10rem]">
                <Link to={`/product/${product.slug}`} className="block size-16 overflow-hidden rounded-lg bg-surface">
                  {image && <img src={thumb(image, 160)} alt="" loading="lazy" className="size-full object-contain p-1" />}
                </Link>
                <div className="min-w-0">
                  <p className="text-sm text-muted">{label}</p>
                  <Link to={`/product/${product.slug}`} className="line-clamp-2 font-medium hover:text-brand-600">
                    {product.name}
                  </Link>
                </div>
                <div className="col-start-2 sm:col-start-auto sm:text-right sm:[&>div]:justify-end">
                  <Price value={priceOf(product) * quantity} />
                  <p className="text-sm text-muted tabular-nums">
                    {quantity} {unit}
                  </p>
                </div>
                {variant && (
                  <AddToCartButton
                    key={`${variant.id}-${quantity}`}
                    productId={product.id}
                    variantId={variant.id}
                    quantity={quantity}
                    size="sm"
                    className="col-start-2 sm:col-start-auto"
                    track={{ id: variant.id, name: product.name, price: priceOf(product) }}
                  />
                )}
              </li>
            );
          })}
          <li className="flex items-baseline justify-between gap-4 p-4 font-semibold">
            <span>{total}</span>
            <Price value={sum} />
          </li>
        </ul>
      )}
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {links.map((l) => (
          <Link key={l.to} to={l.to} className="font-medium text-brand-700 hover:underline">
            {l.label}
          </Link>
        ))}
      </p>
    </section>
  );
}

/** Заявка с расчётом: телефон и всё, что человек посчитал, уходят менеджеру */
export function LeadBox({ tx, comment, accent = "#fdba74" }: { tx: CalcText; comment: string; accent?: string }) {
  return (
    <section className="mt-6 grid items-center gap-x-8 gap-y-4 rounded-[var(--radius-card)] bg-ink p-5 text-white sm:p-6 lg:grid-cols-2">
      <div>
        <h2 className="text-lg font-semibold" style={{ color: accent }}>
          {tx.leadTitle}
        </h2>
        <p className="mt-1 text-white/80">{tx.leadText}</p>
      </div>
      <div className="[&_.text-danger]:text-[#ffb4a8] [&_.text-success]:text-[#fdba74] [&_input]:text-ink">
        <CallbackForm comment={comment.slice(0, 1000)} submitLabel={tx.leadButton} thanks={tx.leadThanks} />
      </div>
    </section>
  );
}

export function ProductRow({ title, products }: { title: string; products: ProductListItem[] }) {
  if (!products.length) return null;
  return (
    <section className="mt-12" aria-labelledby="prod">
      <h2 id="prod" className="mb-4 text-xl font-semibold">
        {title}
      </h2>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </section>
  );
}
