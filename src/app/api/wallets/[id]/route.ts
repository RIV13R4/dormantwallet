import { ApiError, audit, route } from "@/server/api";
import { queue } from "@/server/queues";
import { getWallet } from "@/server/services/wallets";

export const GET = route(async ({ params }) => (await getWallet(params.id)) ?? missing());
/** Reads balance and history again now. */
export const POST = route(async ({ params, user, ip }) => {
  const w = (await getWallet(params.id)) ?? missing();
  await queue("analysis").add("verify", { walletId: w.id.toString() }, { priority: 1 });
  await audit(user.id, "wallet.verify", { id: w.id.toString() }, ip);
});
function missing(): never { throw new ApiError(404, "NOT_FOUND", "Wallet not found."); }
