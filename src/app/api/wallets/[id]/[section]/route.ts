import { z } from "zod";
import { ApiError, route } from "@/server/api";
import { evidenceStatus } from "@/server/intelligence/records";
import { getWallet, walletActivity, walletBalances, walletIntelligence, walletTransactions } from "@/server/services/wallets";

const page = z.coerce.number().int().min(1).max(1000).catch(1);
export const GET = route(async ({ req, params: { id, section } }) => {
  if (!(await getWallet(id))) throw new ApiError(404, "NOT_FOUND", "Wallet not found.");
  if (section === "transactions") return walletTransactions(id, page.parse(req.nextUrl.searchParams.get("page") ?? 1));
  if (section === "balances") return { items: await walletBalances(id) };
  if (section === "activity") return { items: await walletActivity(id) };
  if (section === "intelligence") return walletIntelligence(id);
  if (section === "security") { const { risks } = await walletIntelligence(id); return { status: evidenceStatus(risks.length), items: risks }; }
  throw new ApiError(404, "NOT_FOUND", "Unknown section.");
});
