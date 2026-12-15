import { formatUnits } from "@/server/domain/units";
import { audit, limit, route } from "@/server/api";
import { big } from "@/server/services/store";
import { exportWallets, walletQuery } from "@/server/services/wallets";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const GET = route(async ({ req, user, ip }) => {
  await limit(`export:${user.id}`, 10, 600);
  const q = walletQuery.parse(Object.fromEntries(req.nextUrl.searchParams));
  const rows = await exportWallets(q);
  await audit(user.id, "wallets.export", { rows: rows.length }, ip);
  const head = ["network", "address", "label", "native_balance", "symbol", "value_eur", "value_usd", "listed_tokens_eur", "class_by_spending", "class_by_movement", "score", "confidence", "first_activity", "last_movement", "last_incoming", "last_outgoing", "never_spent", "tx_count", "last_verified"];
  const lines = rows.map((w) => [w.network.key, w.address, w.label, w.balance && formatUnits(big(w.balance), w.network.decimals).replace(/,/g, ""), w.network.symbol, w.valueEur, w.valueUsd, w.tokensEur, w.spendClass, w.classification, w.score, w.confidence,
    w.firstActivityAt, w.lastActivityAt, w.lastIncomingAt, w.lastOutgoingAt, w.neverSpent, w.txCount, w.balanceCheckedAt].map(cell).join(","));
  return new Response([head.join(","), ...lines].join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="dormantwallet-${new Date().toISOString().slice(0, 10)}.csv"` } });
});
