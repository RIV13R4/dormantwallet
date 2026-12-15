import type { AlertType, Prisma, Wallet } from "@prisma/client";
import { db } from "../db";
import { assess, METHOD_VERSION, rateConfidence } from "../domain/dormancy";
import { parseDecimal, formatUnits, valueOf } from "../domain/units";
import type { Settings } from "../settings";
import type { BalanceReading, ChainAdapter, HistoryReading } from "../adapters/types";
import { big, dec } from "./store";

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
  const lastActivityAt = later(h.lastIncomingAt, h.lastOutgoingAt, w.seenLastAt);
  const facts = { firstActivityAt, lastActivityAt, lastIncomingAt: h.lastIncomingAt, lastOutgoingAt: h.lastOutgoingAt, neverSpent: h.neverSpent };
  const txCount = h.sentCount ?? w.txCount;
  const result = assess({ ...facts, txCount, seenFirstAt: w.seenFirstAt }, now, settings.thresholds);
  const confidence = rateConfidence({ ...facts, complete: h.complete, reconciled: h.reconciled });
  const alerts = w.classification === "UNASSESSED" || (w.spendClass === "ACTIVE" && !settings.alertActive) ? [] : changes(net, w, h, balance, lastActivityAt);
  const known = h.tokens ? await db.token.findMany({ where: { networkId: net.id } }) : [];
  const held = known.flatMap((token) => {
    const amount = h.tokens!.find((t) => t.contract === token.contract)?.amount;
    return amount === undefined ? [] : [{ token, amount, eur: token.priceEur ? valueOf(amount, token.decimals, token.priceEur.toFixed()) : null }];
  });
  const tokensEur = held.reduce((s, x) => s + (x.eur ? parseDecimal(x.eur, 2) : 0n), 0n);

  await db.$transaction(async (tx) => {
    if (h.movements.length) {
      await tx.transaction.createMany({ skipDuplicates: true, data: h.movements.map((m) => ({ networkId: net.id, hash: m.hash, height: m.height, time: m.time })) });
      const ids = new Map((await tx.transaction.findMany({ where: { networkId: net.id, hash: { in: h.movements.map((m) => m.hash) } }, select: { id: true, hash: true } })).map((t) => [t.hash, t.id]));
      await tx.walletActivity.createMany({ skipDuplicates: true, data: h.movements.map((m) => ({ walletId: id, transactionId: ids.get(m.hash)!, direction: m.direction, amount: dec(m.amount), time: m.time })) });
    }
    for (const { token, amount, eur } of held) {
      const last = await tx.walletBalance.findFirst({ where: { walletId: id, tokenId: token.id }, orderBy: { observedAt: "desc" } });
      if (last ? big(last.amount) !== amount : amount > 0n) await tx.walletBalance.create({ data: { walletId: id, tokenId: token.id, amount: dec(amount), valueEur: eur } });
    }
    if (result.score !== null && (result.score !== w.score || result.classification !== w.classification)) {
      await tx.walletDormancyScore.create({ data: { walletId: id, score: result.score, classification: result.classification, components: result.components, methodVersion: METHOD_VERSION } });
    }
    await tx.wallet.update({
      where: { id },
      data: {
        ...facts, txCount, kind: "ACCOUNT", historyComplete: h.complete, historyCheckedAt: now, historyError: null, historyAttempts: 0, classification: result.classification, spendClass: result.spendClass, score: result.score,
        confidence, confidenceNote: h.notes.join(" ") || null, tokensEur: h.tokens ? formatUnits(tokensEur, 2).replace(/,/g, "") : null,
      },
    });
    if (alerts.length) await tx.alert.createMany({ data: alerts.map((a) => ({ ...a, walletId: id })) });
  }, { timeout: 30_000 });
}

function changes(net: Net, w: Wallet, h: HistoryReading, balance: bigint, lastActivityAt: Date | null) {
  const alerts: { type: AlertType; message: string; data: Prisma.InputJsonValue }[] = [];
  const since = { previousActivity: w.lastActivityAt?.toISOString() ?? null, balance: formatUnits(balance, net.decimals), symbol: net.symbol };
  const after = (a: Date | null, b: Date | null) => !!a && !!b && a.getTime() > b.getTime() + (h.toleranceMs ?? 0);
  // The count of sent transactions is exact even when dates are not.
  const newOut = h.sentCount !== undefined && w.txCount !== null ? h.sentCount > w.txCount : w.neverSpent === true ? !!h.lastOutgoingAt : after(h.lastOutgoingAt, w.lastOutgoingAt);
  const newIn = after(h.lastIncomingAt, w.lastIncomingAt);
  if (newOut) {
    const was = w.spendClass;
    alerts.push(was === "ACTIVE" || was === "UNASSESSED"
      ? { type: "OUTGOING", message: "New outgoing transaction.", data: since }
      : { type: "REACTIVATED", message: "Spent again after a dormant period.", data: { ...since, was } });
  }
  if (newIn) alerts.push({ type: "INCOMING", message: "Received funds. Anyone can send to an address: this does not show that its owner has returned.", data: since });
  if (!alerts.length && after(lastActivityAt, w.lastActivityAt)) alerts.push({ type: "BALANCE_CHANGE", message: "New on-chain activity.", data: since });
  return alerts;
}
