import { Prisma } from "@prisma/client";
import { db } from "../db";
import { networkInfo } from "../../networks";
import { parseDecimal } from "../domain/units";
import type { ScannedBlock } from "../adapters/types";

type Net = { id: number; key: string };
type Options = {
  /** Historical job to advance in the same transaction, so a crash can never lose or repeat a block. */
  job?: { id: number; nextHeight: number };
  register: boolean;
  /** Block at the tip: known wallets that appear in it are queued for verification. */
  live?: boolean;
};

export async function storeBlocks(net: Net, blocks: ScannedBlock[], opt: Options) {
  return db.$transaction(async (tx) => {
    let total = 0;
    let created = 0;
    for (const b of blocks) {
      // Constant order avoids deadlocks between workers touching the same addresses.
      const list = [...b.participants].sort((x, y) => (x.address < y.address ? -1 : 1));
      const addresses = list.map((p) => p.address);
      let fresh = 0;
      if (opt.register && list.length) {
        const rows = await tx.$queryRaw<{ inserted: boolean }[]>`
          INSERT INTO "Wallet" ("networkId", "address", "discoveryTx", "seenFirstAt", "seenLastAt")
          SELECT ${net.id}, a, t, ${b.time}, ${b.time} FROM unnest(${addresses}::text[], ${list.map((p) => p.tx)}::text[]) AS x(a, t)
          ON CONFLICT ("networkId", "address") DO UPDATE
            SET "seenFirstAt" = LEAST("Wallet"."seenFirstAt", EXCLUDED."seenFirstAt"), "seenLastAt" = GREATEST("Wallet"."seenLastAt", EXCLUDED."seenLastAt")
            WHERE "Wallet"."seenFirstAt" > EXCLUDED."seenFirstAt" OR "Wallet"."seenLastAt" < EXCLUDED."seenLastAt"
          RETURNING (xmax = 0) AS inserted`;
        fresh = rows.filter((r) => r.inserted).length;
      }
      if (opt.live && list.length) {
        await tx.$executeRaw`
          UPDATE "Wallet" SET "seenLastAt" = GREATEST("seenLastAt", ${b.time}),
            "balanceCheckedAt" = CASE WHEN "classification" <> 'UNASSESSED' OR "balance" > 0 THEN NULL ELSE "balanceCheckedAt" END,
            "historyCheckedAt" = CASE WHEN "classification" <> 'UNASSESSED' THEN NULL ELSE "historyCheckedAt" END
          WHERE "networkId" = ${net.id} AND "address" = ANY(${addresses}::text[])`;
      }
      await tx.blockchainBlock.createMany({
        skipDuplicates: true,
        data: [{ networkId: net.id, height: b.height, hash: b.hash, time: b.time, txCount: b.txCount, addresses: list.length, newWallets: fresh, unaddressed: b.unaddressed, source: b.source }],
      });
      total += list.length;
      created += fresh;
    }
    for (const [address, label] of Object.entries(networkInfo(net.key)?.labels ?? {})) {
      if (blocks.some((b) => b.participants.some((p) => p.address === address))) {
        await tx.wallet.updateMany({ where: { networkId: net.id, address }, data: { label } });
      }
    }
    if (opt.job) {
      await tx.scanJob.update({ where: { id: opt.job.id }, data: { blocksDone: { increment: blocks.length }, addresses: { increment: total }, newWallets: { increment: created } } });
      await tx.scanCheckpoint.update({ where: { jobId: opt.job.id }, data: { nextHeight: opt.job.nextHeight } });
    }
    return { total, created };
  }, { timeout: 120_000, maxWait: 30_000 });
}

export const dec = (v: bigint | string) => new Prisma.Decimal(v.toString());
/** Exact integer out of a NUMERIC column. Never goes through a JavaScript number. */
export const big = (d: Prisma.Decimal) => BigInt(d.toFixed(0));

/** Base units worth `eur` at `price`, with integers. Rounded up for a minimum and down for a maximum. */
export function unitsWorth(eur: number, decimals: number, price: string, round: "up" | "down"): bigint {
  const p = parseDecimal(price, 10);
  const n = parseDecimal(String(eur), 10) * 10n ** BigInt(decimals);
  return round === "up" ? (n + p - 1n) / p : n / p;
}

export async function latestPrice(networkId: number) {
  const p = await db.tokenPrice.findFirst({ where: { networkId }, orderBy: { at: "desc" } });
  return p ? { eur: p.eur.toFixed(), usd: p.usd.toFixed(), at: p.at } : null;
}
