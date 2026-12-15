import { NETWORKS } from "../../networks";
import { db } from "../db";
import { cachedJson, redis } from "../redis";
import { getSettings } from "../settings";
import { plain } from "../api";
import { queue, WORKER_NAMES, WORKERS } from "../queues";

export type ClassRow = { basis: "spend" | "any"; cls: string; wallets: number; eur: string; usd: string };
export type Dashboard = {
  at: string; addresses: number; funded: number; aboveMin: number; assessed: number; contracts: number; eur: string; usd: string;
  classes: ClassRow[]; hourly: { hour: string; addresses: number; assessed: number }[]; networks: number; discovered24h: number; reactivated30d: number;
  scansRunning: number; scansTotal: number; providersUp: number; providersTotal: number;
  byYear: { year: number; network: string; wallets: number; eur: string }[];
};

/** Counted from the database, kept for 20 seconds because some counts read millions of rows. */
export const dashboard = () => cachedJson<Dashboard>("dashboard", 20, async () => {
  const { minBalanceEur } = await getSettings();
  const now = new Date();
  const [[totals], classes, hourly, byYear, networks, [fresh], reactivated30d, scansRunning, scansTotal, providers] = await Promise.all([
    db.$queryRaw<object[]>`SELECT count(*)::int AS addresses, count(*) FILTER (WHERE "balance" > 0)::int AS funded, count(*) FILTER (WHERE "valueEur" >= ${minBalanceEur})::int AS "aboveMin",
      count(*) FILTER (WHERE "classification" <> 'UNASSESSED')::int AS assessed, count(*) FILTER (WHERE "kind" = 'CONTRACT')::int AS contracts,
      coalesce(sum("valueEur") FILTER (WHERE "label" IS NULL AND "kind" = 'ACCOUNT' AND "classification" <> 'UNASSESSED'), 0)::text AS eur, coalesce(sum("valueUsd") FILTER (WHERE "label" IS NULL AND "kind" = 'ACCOUNT' AND "classification" <> 'UNASSESSED'), 0)::text AS usd FROM "Wallet"`,
    db.$queryRaw<ClassRow[]>`SELECT b.basis, b.cls, count(*)::int AS wallets, coalesce(sum("valueEur"), 0)::text AS eur, coalesce(sum("valueUsd"), 0)::text AS usd
      FROM "Wallet" w CROSS JOIN LATERAL (VALUES ('spend', w."spendClass"::text), ('any', w."classification"::text)) AS b(basis, cls)
      WHERE w."classification" <> 'UNASSESSED' AND w."label" IS NULL AND w."valueEur" >= ${minBalanceEur} GROUP BY 1, 2`,
    db.$queryRaw<Dashboard["hourly"]>`SELECT to_char(h, 'YYYY-MM-DD"T"HH24:00:00"Z"') AS hour, coalesce((SELECT sum("newWallets") FROM "BlockchainBlock" WHERE "scannedAt" >= h AND "scannedAt" < h + interval '1 hour'), 0)::int AS addresses,
      (SELECT count(*) FROM "WalletDormancyScore" WHERE "at" >= h AND "at" < h + interval '1 hour')::int AS assessed
      FROM generate_series(date_trunc('hour', now()::timestamp) - interval '23 hours', date_trunc('hour', now()::timestamp), interval '1 hour') AS h ORDER BY h`,
    db.$queryRaw<Dashboard["byYear"]>`SELECT extract(year FROM CASE WHEN w."neverSpent" THEN coalesce(w."firstActivityAt", w."seenFirstAt") ELSE w."lastOutgoingAt" END)::int AS year, n."key" AS network, count(*)::int AS wallets, sum(w."valueEur")::text AS eur
      FROM "Wallet" w JOIN "BlockchainNetwork" n ON n."id" = w."networkId" WHERE w."spendClass" <> 'UNASSESSED' AND w."label" IS NULL AND w."valueEur" >= ${minBalanceEur} GROUP BY 1, 2 ORDER BY 1`,
    db.blockchainNetwork.count({ where: { enabled: true, implemented: true } }),
    db.$queryRaw<{ n: number }[]>`SELECT coalesce(sum("newWallets"), 0)::int AS n FROM "BlockchainBlock" WHERE "scannedAt" > now()::timestamp - interval '24 hours'`,
    db.alert.count({ where: { type: "REACTIVATED", createdAt: { gt: new Date(now.getTime() - 30 * 86_400_000) } } }),
    db.scanJob.count({ where: { status: "RUNNING" } }),
    db.scanJob.count(),
    db.provider.findMany({ where: { lastOkAt: { not: null } }, select: { enabled: true, coolUntil: true } }),
  ]);
  return {
    at: now.toISOString(), ...(totals as Pick<Dashboard, "addresses" | "funded" | "aboveMin" | "assessed" | "contracts" | "eur" | "usd">), classes, hourly, byYear, networks,
    discovered24h: fresh.n, reactivated30d, scansRunning, scansTotal, providersTotal: providers.length, providersUp: providers.filter((p) => p.enabled && !(p.coolUntil && p.coolUntil > now)).length,
  };
});

export type NetworkView = { key: string; name: string; symbol: string; model: string; implemented: boolean; enabled: boolean; tipHeight: number | null; tipAt: string | null; followHeight: number | null; coverageNote: string; blocks: number; first: string | null; last: string | null; addresses: number; eur: string | null; usd: string | null };
export async function networks(): Promise<NetworkView[]> {
  const rows = await db.$queryRaw`
    SELECT n."key", n."name", n."symbol", n."model", n."implemented", n."enabled", n."tipHeight", n."tipAt", n."followHeight", n."coverageNote",
      coalesce(b.n, 0)::int AS blocks, b.first, b.last, coalesce(b.w, 0)::int AS addresses, p."eur", p."usd"
    FROM "BlockchainNetwork" n LEFT JOIN LATERAL (SELECT count(*) AS n, min("time") AS first, max("time") AS last, sum("newWallets") AS w FROM "BlockchainBlock" WHERE "networkId" = n."id") b ON true
      LEFT JOIN LATERAL (SELECT "eur", "usd" FROM "TokenPrice" WHERE "networkId" = n."id" ORDER BY "at" DESC LIMIT 1) p ON true ORDER BY n."id"`;
  return plain(rows) as NetworkView[];
}

/** Share of the blocks of each year that have been read. */
export const coverage = () => cachedJson("coverage", 60, () => db.$queryRaw<{ network: string; year: number; blocks: number; wallets: number }[]>`
  SELECT n."key" AS network, extract(year FROM b."time")::int AS year, count(*)::int AS blocks, sum(b."newWallets")::int AS wallets
  FROM "BlockchainBlock" b JOIN "BlockchainNetwork" n ON n."id" = b."networkId" GROUP BY 1, 2 ORDER BY 1, 2`);

export async function providers() {
  const day = new Date(new Date().toISOString().slice(0, 10));
  const rows = await db.provider.findMany({ orderBy: { id: "asc" }, include: { usage: { where: { day } } } });
  const now = new Date();
  return rows.map(({ usage: [u], ...p }) => ({
    ...p, requests: u?.requests ?? 0, errors: u?.errors ?? 0, rateLimited: u?.rateLimited ?? 0, avgMs: u?.requests ? Math.round(Number(u.totalMs) / u.requests) : null,
    state: !p.enabled ? "OFF" as const : p.coolUntil && p.coolUntil > now ? "PAUSED" as const : p.dailyQuota !== null && (u?.requests ?? 0) >= p.dailyQuota ? "QUOTA" as const : p.lastOkAt ? "OK" as const : "UNUSED" as const,
  }));
}

export async function workers() {
  const beat = Number(await redis().get("dw:heartbeat"));
  const runs = await Promise.all(WORKER_NAMES.map(async (name) => {
    const { title, purpose, perNetwork } = WORKERS[name];
    const counts = await queue(name).getJobCounts("active", "waiting", "failed");
    const targets = perNetwork ? NETWORKS.filter((n) => n.implemented).map((n) => n.key) : [null];
    const last = await Promise.all(targets.map(async (network) => {
      const h = await redis().hgetall(`dw:worker:${name}${network ? `:${network}` : ""}`);
      return { network, at: h.at ? new Date(Number(h.at)).toISOString() : null, ms: h.ms ? Number(h.ms) : null, ok: h.ok === "1", result: h.result ? (JSON.parse(h.result) as Record<string, string | number>) : null };
    }));
    return { name, title, purpose, counts, last };
  }));
  return { alive: Date.now() - beat < 60_000, runs };
}

export const scans = () => db.scanJob.findMany({ orderBy: { id: "desc" }, take: 100, include: { checkpoint: true, network: { select: { key: true, name: true } } } });
export const recentBlocks = (network?: string) => db.blockchainBlock.findMany({ where: network ? { network: { key: network } } : {}, orderBy: { scannedAt: "desc" }, take: 40, include: { network: { select: { key: true, name: true } } } });
export const alerts = (take = 100) => db.alert.findMany({ orderBy: { createdAt: "desc" }, take, include: { wallet: { select: { id: true, address: true, spendClass: true, valueEur: true, network: { select: { key: true, symbol: true } } } } } });
export async function databaseHealth() {
  const [r] = await db.$queryRaw<{ size: string; connections: number; wallets: string; balances: number; history: number }[]>`SELECT pg_size_pretty(pg_database_size(current_database())) AS size,
    (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections, pg_size_pretty(pg_total_relation_size('"Wallet"')) AS wallets,
    (SELECT count(*)::int FROM "Wallet" WHERE "balanceCheckedAt" IS NULL) AS balances,
    (SELECT count(*)::int FROM "Wallet" WHERE "historyCheckedAt" IS NULL AND "balanceCheckedAt" IS NOT NULL AND "kind" <> 'CONTRACT' AND "valueEur" >= ${(await getSettings()).minBalanceEur}) AS history`;
  return r;
}
