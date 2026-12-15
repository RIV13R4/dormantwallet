import type { BlockchainNetwork } from "@prisma/client";
import { db } from "../server/db";
import { adapterFor } from "../server/adapters/registry";
import { networkInfo } from "../networks";
import { big, latestPrice } from "../server/services/store";
import { saveBalances } from "../server/services/verify";
import { budget } from "./context";

/** Balance requests in one run. The sources are shared with discovery, which needs most of their quota. */
const MAX_BATCHES = 2;
/** With few wallets the rotation would otherwise ask about the same ones every minute. */
const MIN_GAP_MS = 3_600_000;

/**
 * Networks whose blocks are too many to read. Dormant wallets have their balance read again in rotation, the one
 * checked longest ago first. Spending costs a fee, so it changes the balance; a changed balance puts the wallet back
 * in the analysis queue (saveBalances) and the analysis raises the alerts. A movement is therefore noticed within one
 * turn of the rotation, and `oldestHours` says how long that is.
 */
export async function reactivationStep(net: BlockchainNetwork, adapter = adapterFor(net.key)): Promise<Record<string, number | string>> {
  if (networkInfo(net.key)?.followsBlocks) return { skipped: "new blocks are read instead" };
  const price = await latestPrice(net.id);
  if (!price) return { skipped: "no price yet" };
  const go = budget();
  let checked = 0, changed = 0, oldestHours = 0;
  for (let i = 0; i < MAX_BATCHES && go(); i++) {
    // Conditions written out, not as parameters, so that the partial index fits.
    const batch = await db.$queryRaw<{ id: bigint; address: string; balance: Parameters<typeof big>[0] | null; hours: number }[]>`
      SELECT "id", "address", "balance", (extract(epoch FROM now()::timestamp - "balanceCheckedAt") / 3600)::float8 AS hours FROM "Wallet"
      WHERE "networkId" = ${net.id} AND "spendClass" NOT IN ('ACTIVE', 'UNASSESSED') AND "valueEur" > 0 AND "label" IS NULL AND "balanceCheckedAt" < ${new Date(Date.now() - MIN_GAP_MS)}
      ORDER BY "balanceCheckedAt" LIMIT ${adapter.balanceBatch}`;
    if (!batch.length) break;
    if (!i) oldestHours = Math.round(batch[0].hours);
    const readings = await adapter.balances(batch.map((w) => w.address));
    await saveBalances(net, batch, readings, price);
    checked += batch.length;
    changed += batch.filter((w) => { const r = readings.get(w.address); return r && w.balance !== null && big(w.balance) !== r.balance; }).length;
  }
  return checked ? { checked, moved: changed, oldestHours } : { skipped: "every dormant wallet was checked in the last hour" };
}
