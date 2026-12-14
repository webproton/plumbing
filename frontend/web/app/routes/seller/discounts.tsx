import { ArrowLeft, ChevronDown, Percent, Save } from "lucide-react";
import { useMemo, useState } from "react";
import { data, Form, useNavigation } from "react-router";

import { Alert, Button, Card, Input, PageTitle } from "~/components/ui";
import { tFromMatches } from "~/i18n";
import { Link, useT } from "~/i18n/react";
import { ApiError } from "~/lib/api.server";
import { requireSeller } from "~/lib/seller.server";

import type { Route } from "./+types/discounts";

export const meta: Route.MetaFunction = ({ matches }) => [{ title: tFromMatches(matches)("disc.nav") }];

interface DiscountCategory {
  id: number;
  name: string;
  slug: string;
  parent: number | null;
  count: number;
}

interface DiscountRow {
  category: number;
  percent: number;
  until: string | null;
}

interface DiscountsData {
  categories: DiscountCategory[];
  discounts: DiscountRow[];
  today: string;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const api = requireSeller(request, context);
  try {
    return await api.get<DiscountsData>("/manage/discounts/");
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 400)) throw data({ pending: false }, { status: 403 });
    throw e;
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const api = requireSeller(request, context);
  const form = await request.formData();
  const until = String(form.get("until") ?? "") || null;
  const discounts: DiscountRow[] = [];
  for (const [key, value] of form.entries()) {
    const m = /^p_(\d+)$/.exec(key);
    const text = String(value).trim();
    if (m && text !== "") discounts.push({ category: Number(m[1]), percent: Number(text), until });
  }
  try {
    await api.put("/manage/discounts/", { discounts });
    return { ok: true as const };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return data({ ok: false as const }, { status: 400 });
  }
}

type Node = DiscountCategory & { children: Node[] };

/** kept — категории со скидкой: показываем, даже если товаров сейчас нет (иначе скидка потеряется при сохранении) */
function buildTree(rows: DiscountCategory[], parent: number | null, kept: Set<number>): Node[] {
  return rows
    .filter((r) => r.parent === parent)
    .map((r) => ({ ...r, children: buildTree(rows, r.id, kept) }))
    .filter((n) => n.count > 0 || n.children.length > 0 || kept.has(n.id))
    .sort((a, b) => b.count - a.count);
}

export default function Discounts({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const nav = useNavigation();
  const { categories, discounts } = loaderData;
  const ids = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);
  // корни дерева: категории, чей родитель не в списке
  const roots = useMemo(
    () => buildTree(
      categories.map((c) => ({ ...c, parent: c.parent !== null && ids.has(c.parent) ? c.parent : null })),
      null,
      new Set(discounts.map((d) => d.category)),
    ),
    [categories, ids, discounts],
  );
  const initial = Object.fromEntries(discounts.map((d) => [d.category, String(d.percent)]));
  const [values, setValues] = useState<Record<number, string>>(initial);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulk, setBulk] = useState("5");
  const until = discounts.find((d) => d.until)?.until ?? "";

  const set = (id: number, value: string) => setValues((v) => ({ ...v, [id]: value }));
  const applyBulk = () => setValues((v) => ({ ...v, ...Object.fromEntries([...picked].map((id) => [id, bulk])) }));
  const togglePick = (id: number) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="max-w-3xl space-y-5">
      <Link to="/seller/products" className="text-muted hover:text-ink inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" aria-hidden /> {t("prod.nav")}
      </Link>
      <PageTitle subtitle={t("disc.subtitle")}>{t("disc.nav")}</PageTitle>

      <Form method="post" className="space-y-4">
        <Card className="space-y-3 p-4">
          <p className="font-medium">{t("disc.bulk")}</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 text-sm">
              <Input
                type="number"
                min="0"
                max="90"
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
                className="w-20 text-right"
                aria-label={t("disc.percent")}
              />
              {t("disc.bulkOn")}
            </label>
            <Button type="button" variant="secondary" size="sm" onClick={applyBulk} disabled={!picked.size}>
              <Percent className="size-4" aria-hidden /> {t("disc.apply", { n: picked.size })}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              {t("disc.until")}
              <Input type="date" name="until" defaultValue={until} className="w-44" />
            </label>
          </div>
          <p className="text-muted text-sm">{t("disc.hint")}</p>
        </Card>

        <div className="space-y-3">
          {roots.map((root) => (
            <Card key={root.id} className="p-3">
              <Branch
                node={root}
                inherited={0}
                values={values}
                set={set}
                picked={picked}
                togglePick={togglePick}
              />
            </Card>
          ))}
        </div>

        {actionData?.ok === true && nav.state === "idle" && <Alert tone="success">{t("disc.saved")}</Alert>}
        {actionData?.ok === false && <Alert tone="danger">{t("error.generic")}</Alert>}
        <div className="bg-surface/95 sticky bottom-0 py-3">
          <Button type="submit" loading={nav.state !== "idle"}>
            <Save className="size-4" aria-hidden /> {t("disc.save")}
          </Button>
        </div>
      </Form>
    </div>
  );
}

function Branch(props: {
  node: Node;
  inherited: number;
  values: Record<number, string>;
  set: (id: number, v: string) => void;
  picked: Set<number>;
  togglePick: (id: number) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { node, inherited, values } = props;
  const own = values[node.id];
  const effective = own !== undefined && own !== "" ? Number(own) || 0 : inherited;
  return (
    <div>
      <div className="flex items-center gap-1">
        {node.children.length ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={t("disc.expand", { name: node.name })}
            className="text-muted hover:text-ink inline-flex size-8 shrink-0 items-center justify-center rounded-lg"
          >
            <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
        ) : (
          <span className="size-8 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <Row {...props} effective={effective} />
        </div>
      </div>
      {node.children.length > 0 && (
        // свёрнутые подкатегории остаются в форме (hidden), чтобы их % тоже сохранились
        <div className={`border-line ml-4 border-l pl-2 ${open ? "" : "hidden"}`}>
          {node.children.map((child) => (
            <Branch key={child.id} {...props} node={child} inherited={effective} />
          ))}
        </div>
      )}
    </div>
  );
}

function Row({
  node,
  inherited,
  effective,
  values,
  set,
  picked,
  togglePick,
}: {
  node: Node;
  inherited: number;
  effective: number;
  values: Record<number, string>;
  set: (id: number, v: string) => void;
  picked: Set<number>;
  togglePick: (id: number) => void;
}) {
  const t = useT();
  const own = values[node.id] ?? "";
  return (
    <div className={`flex min-h-11 flex-wrap items-center gap-3 rounded-lg px-1 ${effective > 0 ? "bg-red-50" : ""}`}>
      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={picked.has(node.id)}
          onChange={() => togglePick(node.id)}
          className="accent-brand-600 size-4"
          aria-label={t("disc.pick", { name: node.name })}
        />
        <span className="font-medium">{node.name}</span> <span className="text-muted">{node.count}</span>
      </label>
      <label className="flex items-center gap-1 text-sm">
        <Input
          name={`p_${node.id}`}
          type="number"
          min="0"
          max="90"
          inputMode="numeric"
          value={own}
          placeholder={inherited ? String(inherited) : "0"}
          onChange={(e) => set(node.id, e.target.value)}
          className="w-20 text-right"
          aria-label={t("disc.percentFor", { name: node.name })}
        />
        %
      </label>
      <span className="w-32 text-xs">
        {effective > 0 ? (
          <span className="text-danger font-semibold">
            −{effective}% {own === "" && inherited ? t("disc.inherited") : ""}
          </span>
        ) : (
          <span className="text-muted">{t("disc.none")}</span>
        )}
      </span>
    </div>
  );
}
