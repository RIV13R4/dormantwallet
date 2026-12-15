import type { BlockchainNetwork } from "@prisma/client";
import { db } from "../server/db";
import { env } from "../server/env";
import { log } from "../server/log";
import { adapterFor } from "../server/adapters/registry";
import type { ChainAdapter } from "../server/adapters/types";
import { assess, METHOD_VERSION } from "../server/domain/dormancy";
import { networkInfo } from "../networks";
import { countHeights, passPlan } from "../server/domain/passes";
import { ProviderClient, ProviderUnavailable } from "../server/providers/client";
import { latestPrice, storeBlocks } from "../server/services/store";
import { analyseWallet, saveBalances } from "../server/services/verify";
import { getSettings } from "../server/settings";
import { budget, stop } from "./context";

type Result = Record<string, number | string>;
const MAX_PENDING_BALANCES = 50_000;
/** Sources are shared: finding more addresses is pointless while this many wait for analysis. */
const MAX_PENDING_HISTORIES = 3_000;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

async function refreshTip(net: BlockchainNetwork, adapter: ChainAdapter) {
  const tip = await adapter.tip();
  await db.blockchainNetwork.update({ where: { id: net.id }, data: { tipHeight: tip, tipAt: new Date() } });
  return tip;
}

/** New blocks: wallets we already know are queued for verification when they appear. */
export async function discoveryStep(net: BlockchainNetwork, adapter = adapterFor(net.key)): Promise<Result> {
  const settings = await getSettings();
  const last = (await refreshTip(net, adapter)) - adapter.confirmations;
  if (!networkInfo(net.key)?.followsBlocks) return { tip: last, skipped: "wallets are rechecked instead" };
  if (!settings.followChain) return { tip: last, skipped: "following is off" };
  // First run starts at the tip. The past belongs to the historical indexer.
  let next = net.followHeight ?? last;
  const go = budget();
  let read = 0;
  while (next <= last && go()) {
    const heights = Array.from({ length: Math.min(adapter.blockBatch, last - next + 1) }, (_, i) => next + i);
    const blocks = await adapter.blocks(heights);
    await storeBlocks(net, blocks, { register: settings.registerFromLive, live: true });
    next = heights[heights.length - 1] + 1;
    await db.blockchainNetwork.update({ where: { id: net.id }, data: { followHeight: next } });
    read += blocks.length;
  }
  return { blocks: read, behind: Math.max(0, last - next + 1) };
}

async function nextPass(net: BlockchainNetwork, adapter: ChainAdapter) {
  const done = await db.scanJob.count({ where: { networkId: net.id, automatic: true } });
  const pass = passPlan(done, adapter.firstStep);
  if (!pass) return null;
  const tip = net.tipHeight ?? (await refreshTip(net, adapter));
  // Anyone seen in the last year is active, so recent history cannot reveal dormant wallets.
  const toHeight = tip - adapter.blocksPerYear;
  return db.scanJob.create({
    data: { networkId: net.id, automatic: true, fromHeight: pass.from, toHeight, step: pass.step, blocksTotal: countHeights(pass.from, toHeight, pass.step), checkpoint: { create: { nextHeight: pass.from } } },
    include: { checkpoint: true },
  });
}

let counted = { at: 0, total: 0 };
/** Counting millions of rows every few seconds for each network is expensive, and this limit does not need to be exact. */
async function walletTotal() {
  if (Date.now() - counted.at > 60_000) counted = { at: Date.now(), total: await db.wallet.count() };
  return counted.total;
}

export async function indexerStep(net: BlockchainNetwork, adapter = adapterFor(net.key)): Promise<Result> {
  const settings = await getSettings();
  if ((await walletTotal()) >= settings.maxWallets) return { skipped: "wallet limit reached" };
  const [{ pending }] = await db.$queryRaw<{ pending: number }[]>`SELECT count(*)::int AS pending FROM "Wallet" WHERE "networkId" = ${net.id} AND "balanceCheckedAt" IS NULL`;
  if (pending >= MAX_PENDING_BALANCES) return { skipped: "waiting for balances", pending };

  const [{ histories }] = await db.$queryRaw<{ histories: number }[]>`
    SELECT count(*)::int AS histories FROM "Wallet" WHERE "networkId" = ${net.id} AND "historyCheckedAt" IS NULL AND "kind" <> 'CONTRACT' AND "historyAttempts" < 5 AND "valueEur" >= ${settings.minBalanceEur}`;
  const running = await db.scanJob.findFirst({ where: { networkId: net.id, type: "HISTORICAL", status: "RUNNING" }, orderBy: [{ automatic: "asc" }, { id: "asc" }], include: { checkpoint: true } });
  // Scans started by a person are never held back.
  if (histories >= MAX_PENDING_HISTORIES && (!running || running.automatic)) return { skipped: "waiting for the analysis queue", pending: histories };
  const job = running ?? (settings.autopilot ? await nextPass(net, adapter) : null);
  if (!job) return { skipped: "no scan to run" };

  const go = budget();
  let next = job.checkpoint!.nextHeight;
  let read = 0;
  let wallets = 0;
  while (next <= job.toHeight && go()) {
    const state = await db.scanJob.findUnique({ where: { id: job.id }, select: { status: true } });
    if (state?.status !== "RUNNING") return { job: job.id, blocks: read, stopped: state?.status ?? "deleted" };
    const heights: number[] = [];
    for (let h = next; h <= job.toHeight && heights.length < adapter.blockBatch; h += job.step) heights.push(h);
    const after = heights[heights.length - 1] + job.step;
    const known = new Set((await db.blockchainBlock.findMany({ where: { networkId: net.id, height: { in: heights } }, select: { height: true } })).map((b) => b.height));
    const missing = heights.filter((h) => !known.has(h));
    try {
      const blocks = missing.length ? await adapter.blocks(missing) : [];
      const r = await storeBlocks(net, blocks, { register: true, job: { id: job.id, nextHeight: after } });
      if (known.size) await db.scanJob.update({ where: { id: job.id }, data: { blocksDone: { increment: known.size } } });
      wallets += r.created;
      read += blocks.length;
      next = after;
    } catch (e) {
      if (e instanceof ProviderUnavailable) throw e;
      const j = await db.scanJob.update({ where: { id: job.id }, data: { failures: { increment: 1 }, lastError: `Height ${missing[0]}: ${message(e)}` } });
      // Keeps the checkpoint. After many failures a person has to look at it and resume.
      if (j.failures >= 25) await db.scanJob.update({ where: { id: job.id }, data: { status: "FAILED" } });
      throw e;
    }
  }
  if (next > job.toHeight) await db.scanJob.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { status: "COMPLETED", finishedAt: new Date() } });
  return { job: job.id, blocks: read, newWallets: wallets };
}

export async function balanceStep(net: BlockchainNetwork, adapter = adapterFor(net.key)): Promise<Result> {
  const settings = await getSettings();
  const price = await latestPrice(net.id);
  if (!price) return { skipped: "no price yet" };
  const stale = new Date(Date.now() - settings.recheckDays * 86_400_000);
  const select = { id: true, address: true, balance: true } as const;
  const go = budget();
  let checked = 0;
  let positive = 0;
  while (go()) {
    let batch = await db.wallet.findMany({ where: { networkId: net.id, balanceCheckedAt: null }, orderBy: { id: "asc" }, take: adapter.balanceBatch, select });
    if (!batch.length) batch = await db.wallet.findMany({ where: { networkId: net.id, valueEur: { gte: settings.minBalanceEur }, balanceCheckedAt: { lt: stale } }, take: adapter.balanceBatch, select });
    if (!batch.length) break;
    positive += await saveBalances(net, batch, await adapter.balances(batch.map((w) => w.address)), price);
    checked += batch.length;
  }
  return { checked, positive };
}

export async function analysisStep(net: BlockchainNetwork, adapter = adapterFor(net.key)): Promise<Result> {
  const settings = await getSettings();
  const go = budget();
  let analysed = 0;
  let failed = 0;
  while (go()) {
    // Assessed wallets that moved stay in the queue even if they were emptied.
    const batch = await db.$queryRaw<{ id: bigint }[]>`
      SELECT "id" FROM "Wallet" WHERE "networkId" = ${net.id} AND "historyCheckedAt" IS NULL AND "balanceCheckedAt" IS NOT NULL AND "kind" <> 'CONTRACT' AND "historyAttempts" < 5
        AND ("valueEur" >= ${settings.minBalanceEur} OR "classification" <> 'UNASSESSED')
      -- Dormant wallets that just moved first, then the ones not seen for longest: the likeliest to be dormant.
      -- Active wallets that moved again stay active and raise no alert, so unless those alerts are on they go last,
      -- for 30 days at most: with older dates they would end up looking dormant.
      ORDER BY "historyAttempts", CASE WHEN "spendClass" = 'UNASSESSED' THEN 1 WHEN "spendClass" = 'ACTIVE' AND "lastActivityAt" > now() - interval '30 days' AND NOT ${settings.alertActive}::boolean THEN 2 ELSE 0 END, "seenLastAt" LIMIT ${adapter.historyBatch}`;
    if (!batch.length) break;
    const results = await Promise.allSettled(batch.map((w) => analyseOne(net, adapter, w.id, settings)));
    const down = results.find((r) => r.status === "rejected");
    analysed += results.filter((r) => r.status === "fulfilled" && r.value).length;
    failed += results.filter((r) => r.status === "fulfilled" && !r.value).length;
    if (down) throw (down as PromiseRejectedResult).reason;
  }
  return { analysed, failed };
}

async function analyseOne(net: BlockchainNetwork, adapter: ChainAdapter, id: bigint, settings: Awaited<ReturnType<typeof getSettings>>) {
  try {
    await analyseWallet(net, adapter, id, settings);
    return true;
  } catch (e) {
    if (e instanceof ProviderUnavailable) throw e;
    log.warn({ wallet: id.toString(), network: net.key, error: message(e) }, "history could not be read");
    await db.wallet.update({ where: { id }, data: { historyAttempts: { increment: 1 }, historyError: message(e) } });
    return false;
  }
}

/** On request from the interface: one wallet, at any balance. */
export async function verifyOne(walletId: bigint): Promise<Result> {
  const w = await db.wallet.findUniqueOrThrow({ where: { id: walletId }, include: { network: true } });
  const adapter = adapterFor(w.network.key);
  const price = await latestPrice(w.networkId);
  if (!price) throw new Error("No price yet");
  const readings = await adapter.balances([w.address]);
  if (!readings.size) throw new Error("The source does not recognise this address");
  await saveBalances(w.network, [w], readings, price);
  await analyseWallet(w.network, adapter, walletId, await getSettings(), { exact: true });
  return { verified: w.address };
}

/** Time alone moves wallets between classes, and thresholds can change. */
export async function dormancyStep(now = new Date()): Promise<Result> {
  const { thresholds } = await getSettings();
  let cursor = 0n;
  let reviewed = 0;
  let changed = 0;
  for (;;) {
    const rows = await db.wallet.findMany({ where: { id: { gt: cursor }, classification: { not: "UNASSESSED" } }, orderBy: { id: "asc" }, take: 1000 });
    if (!rows.length) return { reviewed, changed };
    cursor = rows[rows.length - 1].id;
    reviewed += rows.length;
    for (const w of rows) {
      const r = assess(w, now, thresholds);
      if (r.score === null || (r.score === w.score && r.classification === w.classification && r.spendClass === w.spendClass)) continue;
      changed++;
      await db.$transaction([
        db.wallet.update({ where: { id: w.id }, data: { score: r.score, classification: r.classification, spendClass: r.spendClass } }),
        db.walletDormancyScore.create({ data: { walletId: w.id, score: r.score, classification: r.classification, components: r.components, methodVersion: METHOD_VERSION } }),
      ]);
    }
  }
}

let coingecko: ProviderClient | undefined;
export async function priceStep(): Promise<Result> {
  const key = env().COINGECKO_API_KEY;
  coingecko ??= new ProviderClient("coingecko", key ? { "x-cg-demo-api-key": key } : {});
  const nets = await db.blockchainNetwork.findMany({ where: { implemented: true } });
  const ids = new Set(nets.flatMap((n) => [n.priceId, ...(networkInfo(n.key)?.tokens ?? []).map((t) => t.priceId)]));
  const r = await coingecko.get<Record<string, { eur: number; usd: number }>>(`https://api.coingecko.com/api/v3/simple/price?ids=${[...ids].join(",")}&vs_currencies=eur,usd&precision=full`);
  let revalued = 0;
  for (const n of nets) {
    const p = r[n.priceId];
    if (!(p?.eur > 0 && p?.usd > 0)) continue;
    const before = await latestPrice(n.id);
    // Through text: the number is never used for arithmetic.
    await db.tokenPrice.create({ data: { networkId: n.id, eur: String(p.eur), usd: String(p.usd), source: "coingecko" } });
    // Revaluing rewrites every funded wallet, so only when the price really moved.
    if (before && Math.abs(Number(before.eur) / p.eur - 1) < 0.005) {
      const done = await db.setting.findUnique({ where: { key: `valued:${n.key}` } });
      if (done && Math.abs(Number(done.value) / p.eur - 1) < 0.005) continue;
    }
    revalued += await db.$executeRaw`
      UPDATE "Wallet" SET "valueEur" = trunc("balance" * ${String(p.eur)}::text::numeric / power(10::numeric, ${n.decimals}::int), 2), "valueUsd" = trunc("balance" * ${String(p.usd)}::text::numeric / power(10::numeric, ${n.decimals}::int), 2)
      WHERE "networkId" = ${n.id} AND "balance" > 0`;
    await db.setting.upsert({ where: { key: `valued:${n.key}` }, create: { key: `valued:${n.key}`, value: p.eur }, update: { value: p.eur } });
  }
  for (const n of nets) for (const { priceId, contract, ...t } of networkInfo(n.key)?.tokens ?? []) {
    const p = r[priceId];
    const data = { ...t, ...(p?.eur > 0 && p?.usd > 0 && { priceEur: String(p.eur), priceUsd: String(p.usd), pricedAt: new Date() }) };
    const key = { networkId: n.id, contract };
    await db.token.upsert({ where: { networkId_contract: key }, create: { ...key, ...data }, update: data });
  }
  return { networks: nets.length, revalued };
}

const DELETE_BATCH = 5000;
/** Before this moment records are deleted, or null when they are kept for ever. */
export const cutoff = (days: number, now: Date) => (days > 0 ? new Date(now.getTime() - days * 86_400_000) : null);

/** Daily cleaning. Blocks and wallets are the product itself and are never deleted here, whatever the settings say. */
export async function maintenanceStep(now = new Date()): Promise<Result> {
  const { retention } = await getSettings();
  const go = budget();
  // In small groups, so that no table stays locked. What does not fit in this run waits for the next one.
  const clear = async (days: number, remove: (before: Date) => Promise<number>) => {
    const before = cutoff(days, now);
    let total = 0;
    for (let n = DELETE_BATCH; before && n === DELETE_BATCH && go(); total += n) n = await remove(before);
    return total;
  };
  const sessions = (await db.session.deleteMany({ where: { expiresAt: { lt: now } } })).count;
  const alerts = await clear(retention.alerts, (d) => db.$executeRaw`DELETE FROM "Alert" WHERE "id" IN (SELECT "id" FROM "Alert" WHERE "readAt" IS NOT NULL AND "readAt" < ${d} LIMIT ${DELETE_BATCH})`);
  // The last score of each wallet always stays: the alert rules and its profile use it.
  const scores = await clear(retention.scores, (d) => db.$executeRaw`DELETE FROM "WalletDormancyScore" WHERE "id" IN (SELECT s."id" FROM "WalletDormancyScore" s WHERE s."at" < ${d}
    AND EXISTS (SELECT 1 FROM "WalletDormancyScore" n WHERE n."walletId" = s."walletId" AND (n."at", n."id") > (s."at", s."id")) LIMIT ${DELETE_BATCH})`);
  const audits = await clear(retention.audit, (d) => db.$executeRaw`DELETE FROM "AuditLog" WHERE "id" IN (SELECT "id" FROM "AuditLog" WHERE "at" < ${d} LIMIT ${DELETE_BATCH})`);
  const before = cutoff(retention.usage, now);
  const usage = before ? (await db.providerUsage.deleteMany({ where: { day: { lt: before } } })).count : 0;
  const done = { alerts, scores, audits, usage, sessions };
  if (alerts + scores + audits + usage) await db.auditLog.create({ data: { action: "maintenance.clean", detail: done } });
  return stop.requested ? { ...done, stopped: "the service is closing" } : done;
}
