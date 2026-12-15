import { z } from "zod";
import { NORMALIZERS } from "@/server/adapters/registry";
import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";
import { queue } from "@/server/queues";
import { listWallets, walletQuery } from "@/server/services/wallets";

export const GET = route(({ req }) => listWallets(walletQuery.parse(Object.fromEntries(req.nextUrl.searchParams))));

/** Registers an address by hand and analyses it at once. Public data only. */
const body = z.object({ network: z.string().max(30), address: z.string().min(20).max(120) });
export const POST = route(async ({ req, user, ip }) => {
  const b = body.parse(await req.json());
  const address = NORMALIZERS[b.network]?.(b.address);
  if (!address) throw new ApiError(400, "BAD_ADDRESS", "That is not a valid address on this network.");
  const net = await db.blockchainNetwork.findUniqueOrThrow({ where: { key: b.network } });
  const key = { networkId: net.id, address };
  const now = new Date();
  const known = await db.wallet.findUnique({ where: { networkId_address: key } });
  // The sighting date is provisional until the history is read: "today" is the only thing we know.
  const w = known ?? (await db.wallet.create({ data: { ...key, seenFirstAt: now, seenLastAt: new Date(0) } }));
  await queue("analysis").add("verify", { walletId: w.id.toString() }, { priority: 1 });
  await audit(user.id, "wallet.lookup", { network: b.network, address }, ip);
  return { id: w.id, known: !!known };
});
