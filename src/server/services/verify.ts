import type { AlertType, Prisma, Wallet } from "@prisma/client";
import { db } from "../db";
import { assess, METHOD_VERSION, rateConfidence } from "../domain/dormancy";
import { parseDecimal, formatUnits, valueOf } from "../domain/units";
import type { Settings } from "../settings";
import type { BalanceReading, ChainAdapter, HistoryReading } from "../adapters/types";
import { big, dec, latestPrice } from "./store";

type Net = { id: number; key: string; symbol: string; decimals: number };
type Price = { eur: string; usd: string };
const later = (...d: (Date | null)[]) => d.reduce<Date | null>((a, b) => (b && (!a || b > a) ? b : a), null);

/** Stores fresh balance readings. Returns how many wallets hold a positive balance. */
export async function saveBalances(net: Net, wallets: Pick<Wallet, "id" | "address" | "balance">[], readings: Map<string, BalanceReading>, price: Price) {
  const rows = wallets.map((w) => {
    const r = readings.get(w.address);
    const changed = !!r && (w.balance === null ? r.balance > 0n : big(w.balance) !== r.balance);
    return { w, r, changed, eur: r ? valueOf(r.balance, net.decimals, price.eur) : null, usd: r ? valueOf(r.balance, net.decimals, price.usd) : null };
  });
  await db.$transaction([
    db.$executeRaw`
      UPDATE "Wallet" w SET "balance" = COALESCE(x.b, w."balance"), "totalReceived" = COALESCE(x.r, w."totalReceived"), "txCount" = COALESCE(x.n, w."txCount"),
        "valueEur" = COALESCE(x.e, w."valueEur"), "valueUsd" = COALESCE(x.u, w."valueUsd"), "balanceCheckedAt" = now(),
        "historyCheckedAt" = CASE WHEN x.c THEN NULL ELSE w."historyCheckedAt" END,
        "historyAttempts" = CASE WHEN x.c THEN 0 ELSE w."historyAttempts" END
      FROM unnest(${rows.map((x) => x.w.id)}::bigint[], ${rows.map((x) => x.r?.balance.toString() ?? null)}::text[]::numeric[], ${rows.map((x) => x.r?.totalReceived?.toString() ?? null)}::text[]::numeric[],
        ${rows.map((x) => x.r?.txCount ?? null)}::int[], ${rows.map((x) => x.eur)}::text[]::numeric[], ${rows.map((x) => x.usd)}::text[]::numeric[], ${rows.map((x) => x.changed)}::boolean[]) AS x(id, b, r, n, e, u, c)
      WHERE w."id" = x.id`,
    db.walletBalance.createMany({ data: rows.filter((x) => x.changed).map((x) => ({ walletId: x.w.id, amount: dec(x.r!.balance), valueEur: x.eur })) }),
  ]);
  return rows.filter((x) => x.r && x.r.balance > 0n).length;
}

/** Reads the history of one wallet, classifies it and raises alerts if something moved since last time. */
export async function analyseWallet(net: Net, adapter: ChainAdapter, id: bigint, settings: Settings, { exact = false, now = new Date() } = {}) {
  const w = await db.wallet.findUniqueOrThrow({ where: { id } });
  if (w.balance === null) throw new Error("The balance has to be read first");
  const balance = big(w.balance);
  const h = await adapter.history(w.address, { balance, totalReceived: w.totalReceived ? big(w.totalReceived) : null, txCount: w.txCount }, exact);

  if (h.kind === "CONTRACT") {
    await db.wallet.update({ where: { id }, data: { kind: "CONTRACT", historyCheckedAt: now, historyError: null, confidenceNote: h.notes.join(" ") } });
    return;
  }
  // Our own scans are evidence too: never report less activity than we have seen ourselves.
  const firstActivityAt = h.firstActivityAt ?? null;
  // Unless something newer may exist: then the last activity is unknown, and an old sighting would make an active wallet look dormant.
  const lastActivityAt = h.maybeNewer ? null : later(h.lastIncomingAt, h.lastOutgoingAt, w.seenLastAt);
  const facts = { firstActivityAt, lastActivityAt, lastIncomingAt: h.lastIncomingAt, lastOutgoingAt: h.lastOutgoingAt, neverSpent: h.neverSpent };
  const txCount = h.sentCount ?? w.txCount;
  const result = assess({ ...facts, txCount, seenFirstAt: w.seenFirstAt }, now, settings.thresholds);
  const confidence = rateConfidence({ ...facts, complete: h.complete, reconciled: h.reconciled });
  // Only a wallet analysed before can raise alerts.
  const price = w.classification === "UNASSESSED" ? null : ((await latestPrice(net.id))?.eur ?? null);
  const known = h.tokens ? await db.token.findMany({ where: { networkId: net.id } }) : [];
  const held = known.flatMap((token) => {
    const amount = h.tokens!.find((t) => t.contract === token.contract)?.amount;
    return amount === undefined ? [] : [{ token, amount, eur: token.priceEur ? valueOf(amount, token.decimals, token.priceEur.toFixed()) : null }];
  });
  const tokensEur = held.reduce((s, x) => s + (x.eur ? parseDecimal(x.eur, 2) : 0n), 0n);

  await db.$transaction(async (tx) => {
    const moved: TokenChange[] = [];
    if (h.movements.length) {
      await tx.transaction.createMany({ skipDuplicates: true, data: h.movements.map((m) => ({ networkId: net.id, hash: m.hash, height: m.height, time: m.time })) });
      const ids = new Map((await tx.transaction.findMany({ where: { networkId: net.id, hash: { in: h.movements.map((m) => m.hash) } }, select: { id: true, hash: true } })).map((t) => [t.hash, t.id]));
      await tx.walletActivity.createMany({ skipDuplicates: true, data: h.movements.map((m) => ({ walletId: id, transactionId: ids.get(m.hash)!, direction: m.direction, amount: dec(m.amount), time: m.time })) });
    }
    // Reading the history takes a while. Meanwhile another analysis may have finished, and the same movement must not be
    // reported twice, or the balance may have moved again, and then this wallet has to stay in the queue.
    await tx.$executeRaw`SELECT 1 FROM "Wallet" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    const old = await tx.wallet.findUniqueOrThrow({ where: { id } });
    const outdated = old.balanceCheckedAt === null || big(old.balance!) !== balance;
    const watched = old.classification !== "UNASSESSED" && (old.spendClass !== "ACTIVE" || settings.alertActive);
    const found = watched ? changes(net, old, h) : [];
    if (watched && !found.length && !outdated) found.push(...balanceAlert(net, old, h, lastActivityAt, await lastBalanceChange(tx, id, now), settings, price));
    for (const { token, amount, eur } of held) {
      const last = await tx.walletBalance.findFirst({ where: { walletId: id, tokenId: token.id }, orderBy: { observedAt: "desc" } });
      if (last ? big(last.amount) !== amount : amount > 0n) await tx.walletBalance.create({ data: { walletId: id, tokenId: token.id, amount: dec(amount), valueEur: eur } });
      // The first reading of a token says nothing about when it arrived, so it raises no alert.
      if (last && big(last.amount) !== amount) moved.push({ symbol: token.symbol, decimals: token.decimals, before: big(last.amount), now: amount, price: token.priceEur?.toFixed() ?? null });
    }
    if (result.score !== null && (result.score !== old.score || result.classification !== old.classification)) {
      await tx.walletDormancyScore.create({ data: { walletId: id, score: result.score, classification: result.classification, components: result.components, methodVersion: METHOD_VERSION } });
    }
    await tx.wallet.update({
      where: { id },
      data: {
        ...facts, txCount, kind: "ACCOUNT", historyComplete: h.complete, historyCheckedAt: outdated ? null : now, historyError: null, historyAttempts: 0, classification: result.classification, spendClass: result.spendClass, score: result.score,
        confidence, confidenceNote: h.notes.join(" ") || null, tokensEur: h.tokens ? formatUnits(tokensEur, 2).replace(/,/g, "") : null,
      },
    });
    const alerts = [...found, ...(watched ? tokenAlert(old, moved, settings) : [])].filter((a) => settings.alertTypes.includes(a.type));
    if (alerts.length) await tx.alert.createMany({ data: alerts.map((a) => ({ ...a, walletId: id })) });
    // Many analyses end at once: waiting for a connection is normal and must not count as a failed attempt.
  }, { timeout: 30_000, maxWait: 30_000 });
}

export type FoundAlert = { type: AlertType; message: string; data: Prisma.InputJsonObject };
/** since: when the previous amount was read. */
type Change = { before: bigint; now: bigint; since?: Date };
type TokenChange = Change & { symbol: string; decimals: number; price: string | null };
type Limits = Pick<Settings, "alertMinPercent" | "alertMinEur">;
const size = (c: Change) => (c.now > c.before ? c.now - c.before : c.before - c.now);

/** At least one of the two limits has to be reached. Without any limit, every change counts. */
export function significant(c: Change, decimals: number, price: string | null, { alertMinPercent: percent, alertMinEur: eur }: Limits) {
  if (!percent && !eur) return true;
  if (percent && c.now !== c.before && size(c) * 10_000n >= BigInt(Math.round(percent * 100)) * c.before) return true;
  // Without a price its value is unknown, and an unknown value must not hide a movement.
  return !!eur && c.now !== c.before && (price === null || parseDecimal(valueOf(size(c), decimals, price), 2) >= BigInt(Math.round(eur * 100)));
}

const context = (w: Wallet, decimals: number, symbol: string) => ({ previousActivity: w.lastActivityAt?.toISOString() ?? null, balance: formatUnits(big(w.balance!), decimals), symbol });
const isAfter = (h: HistoryReading, a: Date | null, b: Date | null) => !!a && !!b && a.getTime() > b.getTime() + (h.toleranceMs ?? 0);

function changes(net: Net, w: Wallet, h: HistoryReading): FoundAlert[] {
  const alerts: FoundAlert[] = [];
  const since = context(w, net.decimals, net.symbol);
  // The count of sent transactions is exact even when dates are not.
  const newOut = h.sentCount !== undefined && w.txCount !== null ? h.sentCount > w.txCount : w.neverSpent === true ? !!h.lastOutgoingAt : isAfter(h, h.lastOutgoingAt, w.lastOutgoingAt);
  if (newOut) {
    const was = w.spendClass;
    alerts.push(was === "ACTIVE" || was === "UNASSESSED"
      ? { type: "OUTGOING", message: "New outgoing transaction.", data: since }
      : { type: "REACTIVATED", message: "Spent after a dormant period.", data: { ...since, was } });
  }
  // Some receipts were never dated. One after everything known until now is new all the same.
  if (isAfter(h, h.lastIncomingAt, w.lastIncomingAt ?? w.lastActivityAt)) alerts.push({ type: "INCOMING", message: "Received funds. Anyone can send to an address: this does not show that its owner has returned.", data: since });
  return alerts;
}

/** The change of balance behind this analysis, if there was one. saveBalances has already replaced the balance of the wallet. */
async function lastBalanceChange(db: Prisma.TransactionClient, walletId: bigint, now: Date): Promise<Change | null> {
  const [last] = await db.walletBalance.findMany({ where: { walletId, tokenId: null }, orderBy: { observedAt: "desc" }, take: 1 });
  if (!last) return null;
  // Changes already judged: older than the last score or alert, or than the shortest time those are kept.
  const [score, alert] = await Promise.all([db.walletDormancyScore.findFirst({ where: { walletId }, orderBy: { at: "desc" } }), db.alert.findFirst({ where: { walletId }, orderBy: { createdAt: "desc" } })]);
  const judged = Math.max(score?.at.getTime() ?? 0, alert?.createdAt.getTime() ?? 0, now.getTime() - 29 * 86_400_000);
  if (last.observedAt.getTime() <= judged) return null;
  // By amount and not by position: two workers may have written the same observation.
  const before = await db.walletBalance.findFirst({ where: { walletId, tokenId: null, amount: { not: last.amount } }, orderBy: { observedAt: "desc" } });
  return { before: before ? big(before.amount) : 0n, now: big(last.amount), since: before?.observedAt };
}

/** Only when no transaction explains the movement: the source could not date it, or it is not a transfer. */
export function balanceAlert(net: Net, w: Wallet, h: HistoryReading, lastActivityAt: Date | null, change: Change | null, limits: Limits, price: string | null): FoundAlert[] {
  // A dated transaction since the previous reading explains the change: it was judged when it was dated, or is too close to the one before.
  const dated = change && (change.now > change.before ? h.lastIncomingAt : h.lastOutgoingAt);
  if (change?.since && dated && dated >= change.since) change = null;
  if (!change && !isAfter(h, lastActivityAt, w.lastActivityAt)) return [];
  if (!significant(change ?? { before: 0n, now: 0n }, net.decimals, price, limits)) return [];
  const since = context(w, net.decimals, net.symbol);
  if (!change || change.now === change.before) return [{ type: "BALANCE_CHANGE", message: "New on-chain activity.", data: since }];
  const up = change.now > change.before;
  return [{
    type: "BALANCE_CHANGE", data: { ...since, previousBalance: formatUnits(change.before, net.decimals) },
    message: `Balance ${up ? "up" : "down"} by ${formatUnits(size(change), net.decimals, 8)} ${net.symbol}. The history read does not show the transaction.${up ? " An increase does not show that its owner has returned." : ""}`,
  }];
}

export function tokenAlert(w: Wallet, moved: TokenChange[], limits: Limits): FoundAlert[] {
  const list = moved.filter((t) => significant(t, t.decimals, t.price, limits));
  if (!list.length) return [];
  const text = list.map((t) => `${t.now > t.before ? "+" : "-"}${formatUnits(size(t), t.decimals, 6)} ${t.symbol}`).join(", ");
  return [{
    type: "TOKEN_MOVEMENT", message: `Token balance changed since the last analysis: ${text}.${list.some((t) => t.now > t.before) ? " An increase does not show that its owner has returned." : ""}`,
    data: { previousActivity: w.lastActivityAt?.toISOString() ?? null, tokens: list.map((t) => ({ symbol: t.symbol, before: formatUnits(t.before, t.decimals), now: formatUnits(t.now, t.decimals) })) },
  }];
}
