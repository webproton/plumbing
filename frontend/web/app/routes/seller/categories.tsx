import { ArrowLeft, ChevronDown, Eye, EyeOff } from "lucide-react";
import { data, useFetcher } from "react-router";

import { Card, PageTitle } from "~/components/ui";
import { tFromMatches } from "~/i18n";
import { Link, useT } from "~/i18n/react";
import { ApiError } from "~/lib/api.server";
import { requireSeller } from "~/lib/seller.server";

import type { Route } from "./+types/categories";

export const meta: Route.MetaFunction = ({ matches }) => [{ title: tFromMatches(matches)("cat.nav") }];

interface SwitchRow {
  id: number;
  slug: string;
  name: string;
  parent: number | null;
  depth: number;
  count: number;
  hidden: boolean;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const api = requireSeller(request, context);
  try {
    return { rows: await api.get<SwitchRow[]>("/manage/categories/") };
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) throw data({ pending: false }, { status: 403 });
    throw e;
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const api = requireSeller(request, context);
  const form = await request.formData();
  try {
    await api.patch(`/manage/categories/${Number(form.get("id"))}/`, { hidden: form.get("hidden") === "1" });
    return { ok: true };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return data({ ok: false }, { status: 400 });
  }
}

type Node = SwitchRow & { children: Node[]; total: number };

function buildTree(rows: SwitchRow[], parent: number | null = null): Node[] {
  return rows
    .filter((r) => r.parent === parent)
    .map((r) => {
      const children = buildTree(rows, r.id);
      return { ...r, children, total: r.count + children.reduce((sum, c) => sum + c.total, 0) };
    })
    .filter((n) => n.total > 0 || n.hidden)
    .sort((a, b) => b.total - a.total);
}

export default function Categories({ loaderData }: Route.ComponentProps) {
  const t = useT();
  return (
    <div className="max-w-3xl space-y-5">
      <Link
        to="/seller/products"
        className="text-muted hover:text-ink inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t("prod.nav")}
      </Link>
      <PageTitle subtitle={t("cat.subtitle")} help="categories">{t("cat.nav")}</PageTitle>
      <div className="space-y-3">
        {buildTree(loaderData.rows).map((root) => (
          <Card key={root.id} className="p-3">
            <Branch node={root} off={false} />
          </Card>
        ))}
      </div>
    </div>
  );
}

/** off — выключена категория выше: эта скрыта вместе с ней */
function Branch({ node, off }: { node: Node; off: boolean }) {
  const row = <Row node={node} off={off} />;
  if (!node.children.length) return <div className="pl-6">{row}</div>;
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <ChevronDown
          className="text-muted size-4 shrink-0 transition-transform [[open]>summary>&]:rotate-180"
          aria-hidden
        />
        <div className="min-w-0 flex-1">{row}</div>
      </summary>
      <div className="border-line ml-2 border-l pl-2">
        {node.children.map((child) => (
          <Branch key={child.id} node={child} off={off || node.hidden} />
        ))}
      </div>
    </details>
  );
}

function Row({ node, off }: { node: Node; off: boolean }) {
  const t = useT();
  const fetcher = useFetcher<{ ok: boolean }>();
  const hidden = fetcher.formData ? fetcher.formData.get("hidden") === "1" : node.hidden;
  return (
    <div className="flex min-h-11 items-center gap-3">
      <span className={`min-w-0 flex-1 text-sm ${hidden || off ? "text-muted line-through" : "font-medium"}`}>
        {node.name} <span className="text-muted font-normal">{node.total}</span>
      </span>
      {fetcher.data?.ok === false && <span className="text-danger text-xs">{t("error.generic")}</span>}
      {off ? (
        <span className="text-muted text-xs">{t("cat.withParent")}</span>
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={!hidden}
          aria-label={t("cat.toggle", { name: node.name })}
          onClick={(e) => {
            e.preventDefault(); // внутри <summary>: переключаем, а не раскрываем
            fetcher.submit({ id: node.id, hidden: hidden ? "0" : "1" }, { method: "post" });
          }}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm ${hidden ? "border-line text-muted bg-surface" : "border-brand-500 text-brand-700 bg-white"}`}
        >
          {hidden ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          {hidden ? t("cat.off") : t("cat.on")}
        </button>
      )}
    </div>
  );
}
