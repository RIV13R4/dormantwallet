import { ApiError, audit, limit, route } from "@/server/api";
import { download, walletReport } from "@/server/intelligence/reports";

/** ?format=md|json */
export const GET = route(async ({ req, params, user, ip }) => {
  await limit(`report:${user.id}`, 30, 600);
  const r = /^\d{1,18}$/.test(params.id) ? await walletReport(BigInt(params.id)) : null;
  if (!r) throw new ApiError(404, "NOT_FOUND", "Wallet not found.");
  const format = req.nextUrl.searchParams.get("format");
  await audit(user.id, "report.wallet", { id: params.id, format: format ?? "md" }, ip);
  return download(r, format, `dormantwallet-wallet-${params.id}`);
});
