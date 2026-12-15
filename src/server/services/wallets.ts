import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "../db";
import { NETWORKS } from "../../networks";
import { YEAR_MS } from "../domain/dormancy";
import { latestPrice, unitsWorth } from "./store";

export const CLASSES = ["ACTIVE", "DORMANT", "LONG_DORMANT", "DEEP_DORMANT", "ANCIENT"] as const;
const list = <T extends string>(values: readonly T[]) => z.string().transform((s) => s.split(",").filter(Boolean)).pipe(z.array(z.enum(values as [T, ...T[]])));
const empty = (v: unknown) => (v === "" ? undefined : v);
const num = z.preprocess(empty, z.coerce.number().min(0).optional());
const date = z.preprocess(empty, z.coerce.date().optional());
const flag = z.preprocess((v) => v === "1" || v === "true", z.boolean());

export const SORTS = { value: "valueEur", score: "score", activity: "lastActivityAt", spend: "lastOutgoingAt", incoming: "lastIncomingAt", first: "firstActivityAt", tx: "txCount", discovered: "discoveredAt" } as const;

export const walletQuery = z.object({
  q: z.string().trim().max(120).optional(),
  network: z.string().max(30).optional().transform((v) => v || undefined),
  /** spend: time since the last spend. any: time since any movement. */
  basis: z.enum(["spend", "any"]).catch("spend"),
  class: list(CLASSES).optional(),
  status: z.enum(["assessed", "funded", "all"]).catch("assessed"),
  minEur: num, maxEur: num, minYears: num, minTx: num, maxTx: num, minScore: num,
  /** Everything ever received, valued at today's price. Only networks with transaction outputs have this figure. */
  minReceivedEur: num, maxReceivedEur: num,
  incomingBefore: date, outgoingBefore: date, firstBefore: date,
  confidence: list(["LOW", "MEDIUM", "HIGH"] as const).optional(),
  token: z.string().max(24).optional().transform((v) => v || undefined),
  neverSpent: flag, special: flag,
  sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS]).catch("value"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
  page: z.coerce.number().int().min(1).max(2000).catch(1),
  size: z.coerce.number().int().min(1).max(200).catch(50),
});
export type WalletQuery = z.infer<typeof walletQuery>;

/** The price is the same for every wallet of a network, so the limits are turned into coins and the column is compared as it is. */
async function receivedWhere(f: WalletQuery, nets: { id: number; key: string; decimals: number }[]): Promise<Prisma.WalletWhereInput> {
  const utxo = nets.filter((n) => NETWORKS.some((i) => i.key === n.key && i.model === "UTXO"));
  const priced = (await Promise.all(utxo.map(async (n) => ({ ...n, price: await latestPrice(n.id) })))).filter((n) => n.price);
  const side = (n: (typeof priced)[number], eur: number | undefined, round: "up" | "down") => (eur === undefined ? undefined : unitsWorth(eur, n.decimals, n.price!.eur, round).toString());
  return { OR: priced.map((n) => ({ networkId: n.id, totalReceived: { gte: side(n, f.minReceivedEur, "up"), lte: side(n, f.maxReceivedEur, "down") } })) };
}

export async function walletWhere(f: WalletQuery): Promise<Prisma.WalletWhereInput> {
  const nets = (await db.blockchainNetwork.findMany({ select: { id: true, key: true, decimals: true } })).filter((n) => !f.network || n.key === f.network);
  const and: Prisma.WalletWhereInput[] = [];
  const classField = f.basis === "spend" ? "spendClass" : "classification";
  if (f.q) and.push({ address: f.q.length >= 26 ? { in: [f.q, f.q.toLowerCase()] } : { startsWith: f.q.startsWith("0x") ? f.q.toLowerCase() : f.q } });
  // Plain ids, also for an address without a network: the index on (network, address) needs them.
  if (f.network || f.q) and.push({ networkId: { in: nets.map((n) => n.id) } });
  if (f.minReceivedEur !== undefined || f.maxReceivedEur !== undefined) and.push(await receivedWhere(f, nets));
  if (f.status === "assessed") and.push({ classification: { not: "UNASSESSED" } });
  if (f.status === "funded") and.push({ balance: { gt: 0 } });
  if (f.class?.length) and.push({ [classField]: { in: f.class } });
  if (f.minEur !== undefined || f.maxEur !== undefined) and.push({ valueEur: { gte: f.minEur, lte: f.maxEur } });
  if (f.minTx !== undefined || f.maxTx !== undefined) and.push({ txCount: { gte: f.minTx, lte: f.maxTx } });
  if (f.minScore !== undefined) and.push({ score: { gte: f.minScore } });
  if (f.incomingBefore) and.push({ lastIncomingAt: { lt: f.incomingBefore } });
  if (f.outgoingBefore) and.push({ lastOutgoingAt: { lt: f.outgoingBefore } });
  if (f.firstBefore) and.push({ firstActivityAt: { lt: f.firstBefore } });
  if (f.minYears) {
    const before = { lt: new Date(Date.now() - f.minYears * YEAR_MS) };
    and.push(f.basis === "any" ? { lastActivityAt: before } : { OR: [{ neverSpent: true, seenFirstAt: before }, { neverSpent: false, lastOutgoingAt: before }] });
  }
  if (f.confidence?.length) and.push({ confidence: { in: f.confidence } });
  if (f.neverSpent) and.push({ neverSpent: true });
  if (!f.special) and.push({ label: null });
  if (f.token) and.push({ balances: { some: { token: { symbol: { equals: f.token, mode: "insensitive" } }, amount: { gt: 0 } } } });
  return { AND: and };
}

const listSelect = {
  id: true, address: true, label: true, kind: true, balance: true, valueEur: true, valueUsd: true, tokensEur: true, txCount: true, score: true, classification: true, spendClass: true, confidence: true,
  firstActivityAt: true, lastActivityAt: true, lastIncomingAt: true, lastOutgoingAt: true, neverSpent: true, discoveredAt: true, balanceCheckedAt: true, historyCheckedAt: true,
  network: { select: { key: true, name: true, symbol: true, decimals: true } },
} satisfies Prisma.WalletSelect;
export type WalletRow = Prisma.WalletGetPayload<{ select: typeof listSelect }>;

const order = (f: WalletQuery): Prisma.WalletOrderByWithRelationInput[] => [{ [SORTS[f.sort]]: f.sort === "discovered" ? f.dir : { sort: f.dir, nulls: "last" } }, { id: "asc" }];

export async function listWallets(f: WalletQuery) {
  const where = await walletWhere(f);
  const [all, items] = await Promise.all([
    db.wallet.aggregate({ where, _count: true, _sum: { valueEur: true } }),
    db.wallet.findMany({ where, orderBy: order(f), skip: (f.page - 1) * f.size, take: f.size, select: listSelect }),
  ]);
  return { total: all._count, totalEur: all._sum.valueEur, page: f.page, size: f.size, items };
}

export const EXPORT_LIMIT = 50_000;
export const exportWallets = async (f: WalletQuery) => db.wallet.findMany({ where: await walletWhere(f), orderBy: order(f), take: EXPORT_LIMIT, select: listSelect });

const parseId = (id: string) => (/^\d{1,18}$/.test(id) ? BigInt(id) : -1n);
export const getWallet = (id: string) => db.wallet.findUnique({ where: { id: parseId(id) }, include: { network: true } });

export const walletTransactions = (id: string, page = 1, size = 50) => Promise.all([
  db.walletActivity.count({ where: { walletId: parseId(id) } }),
  db.walletActivity.findMany({ where: { walletId: parseId(id) }, orderBy: { time: "desc" }, skip: (page - 1) * size, take: size, include: { transaction: { select: { hash: true, height: true } } } }),
]).then(([total, items]) => ({ total, page, size, items }));

export const walletBalances = (id: string) => db.walletBalance.findMany({ where: { walletId: parseId(id) }, orderBy: { observedAt: "asc" }, take: 2000, include: { token: { select: { symbol: true, name: true, decimals: true, contract: true } } } });

export const walletActivity = (id: string) => db.$queryRaw<{ year: number; incoming: number; outgoing: number }[]>`
  SELECT extract(year FROM "time")::int AS year, count(*) FILTER (WHERE "direction" = 'IN')::int AS incoming, count(*) FILTER (WHERE "direction" = 'OUT')::int AS outgoing
  FROM "WalletActivity" WHERE "walletId" = ${parseId(id)} GROUP BY 1 ORDER BY 1`;

export async function walletIntelligence(id: string) {
  const walletId = parseId(id);
  const [scores, risks] = await Promise.all([
    db.walletDormancyScore.findMany({ where: { walletId }, orderBy: { at: "desc" }, take: 50 }),
    db.walletRiskAssessment.findMany({ where: { walletId }, include: { vulnerability: true, incident: true } }),
  ]);
  return { scores, risks };
}
