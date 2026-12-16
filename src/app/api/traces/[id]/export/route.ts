import { csv } from "@/lib/csv";
import { ApiError, audit, limit, route } from "@/server/api";
import { traceRows } from "@/server/tracer/view";

const HEAD = ["time_utc", "transaction", "from", "from_name", "to", "to_name", "amount", "asset", "value_eur_today", "kind", "amount_is_a_share", "coinjoin_shape"];
export const GET = route(async ({ params, user, ip }) => {
  await limit(`export:${user.id}`, 10, 600);
  const r = await traceRows(params.id);
  if (!r) throw new ApiError(404, "NOT_FOUND", "This investigation does not exist.");
  await audit(user.id, "trace.export", { id: r.trace.id, rows: r.rows.length }, ip);
  return new Response(csv(HEAD, r.rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="dormantwallet-trace-${r.trace.id}.csv"` } });
});
