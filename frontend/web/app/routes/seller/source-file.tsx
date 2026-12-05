import { LONG_TIMEOUT } from "~/lib/api.server";
import { requireSeller } from "~/lib/seller.server";

import type { Route } from "./+types/source-file";

/** Ресурсный маршрут: текущий прайс источника в Excel (kind=export) или загруженный файл (kind=original) */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const api = requireSeller(request, context);
  const kind = params.kind === "original" ? "original" : "export";
  const upstream = await api.download(`/imports/sources/${Number(params.id)}/${kind}/`, false, LONG_TIMEOUT);
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream",
      "Content-Disposition": upstream.headers.get("Content-Disposition") ?? 'attachment; filename="price.xlsx"',
      "Cache-Control": "private, no-store",
    },
  });
}
