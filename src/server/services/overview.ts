import { z } from "zod";
import type { ProcessState } from "../../worker/context";
import { NETWORKS } from "../../networks";
import { db } from "../db";
import { cachedJson, redis } from "../redis";
import { ALERT_TYPES, getSettings } from "../settings";
import { plain } from "../api";
import type { LogLine } from "../log";
import { queue, requested, WORKER_NAMES, WORKERS } from "../queues";

export type ClassRow = { basis: "spend" | "any"; cls: string; wallets: number; eur: string; usd: string };
export type Dashboard = {
  at: string; addresses: number; funded: number; aboveMin: number; assessed: number; contracts: number; eur: string; usd: string;
  classes: ClassRow[]; hourly: { hour: string; addresses: number; assessed: number }[]; networks: number; discovered24h: number; reactivated30d: number;
  scansRunning: number; scansTotal: number; providersUp: number; providersTotal: number;
  byYear: { year: number; network: string; wallets: number; eur: string }[];
};

/** Counted from the database, kept for a minute because some counts read millions of rows. */
export const dashboard = () => cachedJson<Dashboard>("dashboard", 60, async () => {
  const { minBalanceEur } = await getSettings();
  const now = new Date();
  const [[totals], classes, hourly, byYear, networks, [fresh], reactivated30d, scansRunning, scansTotal, providers] = await Promise.all([
    db.$queryRaw<object[]>`SELECT count(*)::int AS addresses, count(*) FILTER (WHERE "balance" > 0)::int AS funded, count(*) FILTER (WHERE "valueEur" >= ${minBalanceEur})::int AS "aboveMin",
      count(*) FILTER (WHERE "classification" <> 'UNASSESSED')::int AS assessed, count(*) FILTER (WHERE "kind" = 'CONTRACT')::int AS contracts,
      coalesce(sum("valueEur") FILTER (WHERE "label" IS NULL AND "kind" = 'ACCOUNT' AND "classification" <> 'UNASSESSED'), 0)::text AS eur, coalesce(sum("valueUsd") FILTER (WHERE "label" IS NULL AND "kind" = 'ACCOUNT' AND "classification" <> 'UNASSESSED'), 0)::text AS usd FROM "Wallet"`,
    db.$queryRaw<ClassRow[]>`SELECT b.basis, b.cls, count(*)::int AS wallets, coalesce(sum("valueEur"), 0)::text AS eur, coalesce(sum("valueUsd"), 0)::text AS usd
      FROM "Wallet" w CROSS JOIN LATERAL (VALUES ('spend', w."spendClass"::text), ('any', w."classification"::text)) AS b(basis, cls)
      WHERE w."classification" <> 'UNASSESSED' AND w."label" IS NULL AND w."valueEur" >= ${minBalanceEur} GROUP BY 1, 2`,
    db.$queryRaw<Dashboard["hourly"]>`SELECT to_char(h, 'YYYY-MM-DD"T"HH24:00:00"Z"') AS hour, coalesce(b.n, 0)::int AS addresses, coalesce(s.n, 0)::int AS assessed
      FROM generate_series(date_trunc('hour', now()::timestamp) - interval '23 hours', date_trunc('hour', now()::timestamp), interval '1 hour') AS h
        LEFT JOIN (SELECT date_trunc('hour', "scannedAt") AS hour, sum("newWallets") AS n FROM "BlockchainBlock" WHERE "scannedAt" >= date_trunc('hour', now()::timestamp) - interval '23 hours' GROUP BY 1) b ON b.hour = h
        LEFT JOIN (SELECT date_trunc('hour', "at") AS hour, count(*) AS n FROM "WalletDormancyScore" WHERE "at" >= date_trunc('hour', now()::timestamp) - interval '23 hours' GROUP BY 1) s ON s.hour = h ORDER BY h`,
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
/** Counts every block read, so it is kept for a few seconds. Switching a network on or off clears it. */
export const networks = () => cachedJson("networks", 15, async (): Promise<NetworkView[]> => {
  const rows = await db.$queryRaw`
    SELECT n."key", n."name", n."symbol", n."model", n."implemented", n."enabled", n."tipHeight", n."tipAt", n."followHeight", n."coverageNote",
      coalesce(b.n, 0)::int AS blocks, b.first, b.last, coalesce(b.w, 0)::int AS addresses, p."eur", p."usd"
    FROM "BlockchainNetwork" n LEFT JOIN LATERAL (SELECT count(*) AS n, min("time") AS first, max("time") AS last, sum("newWallets") AS w FROM "BlockchainBlock" WHERE "networkId" = n."id") b ON true
      LEFT JOIN LATERAL (SELECT "eur", "usd" FROM "TokenPrice" WHERE "networkId" = n."id" ORDER BY "at" DESC LIMIT 1) p ON true ORDER BY n."id"`;
  return plain(rows) as NetworkView[];
});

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
const oneOf = <T extends string>(values: readonly T[]) => z.enum(values as [T, ...T[]]).optional().catch(undefined);
export const alertQuery = z.object({
  type: oneOf(ALERT_TYPES), network: z.string().max(30).optional().transform((v) => v || undefined), unread: z.preprocess((v) => v === "1" || v === "true", z.boolean()),
  page: z.coerce.number().int().min(1).max(10_000).catch(1), size: z.coerce.number().int().min(1).max(200).catch(100),
});
export async function alertPage(f: z.infer<typeof alertQuery>) {
  const where = { ...(f.type && { type: f.type }), ...(f.unread && { readAt: null }), ...(f.network && { wallet: { network: { key: f.network } } }) };
  const [total, items] = await Promise.all([
    db.alert.count({ where }),
    db.alert.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (f.page - 1) * f.size, take: f.size, include: { wallet: { select: { id: true, address: true, spendClass: true, valueEur: true, network: { select: { key: true, name: true, symbol: true } } } } } }),
  ]);
  return { items, total, page: f.page, size: f.size };
}

export async function queues() {
  return Promise.all(WORKER_NAMES.map(async (name) => {
    const q = queue(name);
    const [n, paused, failed] = await Promise.all([q.getJobCounts("active", "waiting", "paused", "prioritized", "delayed", "failed"), q.isPaused(), q.getFailed(0, 999)]);
    const last = failed[0];
    return {
      name, title: WORKERS[name].title, paused, active: n.active ?? 0, waiting: (n.waiting ?? 0) + (n.paused ?? 0) + (n.prioritized ?? 0), delayed: n.delayed ?? 0, failed: n.failed ?? 0,
      /** Checks asked for by a person: the only ones worth repeating by hand. */
      retryable: failed.filter(requested).length, lastError: last ? { at: last.finishedOn ? new Date(last.finishedOn).toISOString() : null, message: (last.failedReason ?? "").slice(0, 300) } : null,
    };
  }));
}

export const workerProcess = async () => { const p = await redis().get("dw:process"); return p ? (JSON.parse(p) as ProcessState) : null; };
export async function workerLogs(level?: LogLine["level"], text = "") {
  const lines = (await redis().lrange("dw:logs", 0, -1)).map((l) => JSON.parse(l) as LogLine);
  return lines.filter((l) => (!level || l.level === level) && (!text || `${l.message} ${l.detail}`.toLowerCase().includes(text.toLowerCase())));
}

export type DatabaseDetail = {
  size: string; connections: number; maxConnections: number; oldestQuerySeconds: number; statsSince: string | null;
  tables: { name: string; size: string; indexes: string; rows: number; dead: number; seqScans: number; seqRows: number }[];
  unused: { name: string; table: string; size: string }[];
  backup: { at: string; file: string; bytes: number } | null;
};
/** From the statistics PostgreSQL keeps about itself. Row counts are its estimates. */
export const databaseDetail = () => cachedJson<DatabaseDetail>("database", 60, async () => {
  const [[base], tables, unused, backup] = await Promise.all([
    db.$queryRaw<Omit<DatabaseDetail, "tables" | "unused" | "backup">[]>`SELECT pg_size_pretty(pg_database_size(current_database())) AS size, (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections,
      current_setting('max_connections')::int AS "maxConnections", (SELECT to_char(stats_reset AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM pg_stat_database WHERE datname = current_database()) AS "statsSince",
      (SELECT coalesce(max(extract(epoch FROM now() - query_start)), 0)::int FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid()) AS "oldestQuerySeconds"`,
    db.$queryRaw<DatabaseDetail["tables"]>`SELECT relname AS name, pg_size_pretty(pg_total_relation_size(relid)) AS size, pg_size_pretty(pg_indexes_size(relid)) AS indexes, n_live_tup::float8 AS rows, n_dead_tup::float8 AS dead, coalesce(seq_scan, 0)::float8 AS "seqScans", (coalesce(seq_tup_read, 0) / greatest(coalesce(seq_scan, 0), 1))::float8 AS "seqRows"
      FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 8`,
    db.$queryRaw<DatabaseDetail["unused"]>`SELECT s.indexrelname AS name, s.relname AS "table", pg_size_pretty(pg_relation_size(s.indexrelid)) AS size FROM pg_stat_user_indexes s JOIN pg_index i ON i.indexrelid = s.indexrelid
      WHERE s.idx_scan = 0 AND NOT i.indisunique AND pg_relation_size(s.indexrelid) > 1048576 ORDER BY pg_relation_size(s.indexrelid) DESC LIMIT 10`,
    db.setting.findUnique({ where: { key: "backup:last" } }),
  ]);
  return { ...base, tables, unused, backup: (backup?.value ?? null) as DatabaseDetail["backup"] };
});

export async function databaseHealth() {
  const [r] = await db.$queryRaw<{ size: string; connections: number; wallets: string; balances: number; history: number }[]>`SELECT pg_size_pretty(pg_database_size(current_database())) AS size,
    (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections, pg_size_pretty(pg_total_relation_size('"Wallet"')) AS wallets,
    (SELECT count(*)::int FROM "Wallet" WHERE "balanceCheckedAt" IS NULL) AS balances,
    (SELECT count(*)::int FROM "Wallet" WHERE "historyCheckedAt" IS NULL AND "balanceCheckedAt" IS NOT NULL AND "kind" <> 'CONTRACT' AND "valueEur" >= ${(await getSettings()).minBalanceEur}) AS history`;
  return r;
}
