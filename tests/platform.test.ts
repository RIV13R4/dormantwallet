import type { BlockchainNetwork, Wallet } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChainAdapter, HistoryReading } from "@/server/adapters/types";

const db = vi.hoisted(() => {
  const model = () => ({ findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn(), create: vi.fn(), createMany: vi.fn(), count: vi.fn() });
  return { wallet: model(), walletBalance: model(), blockchainNetwork: model(), tokenPrice: model(), setting: model(), session: model(), providerUsage: model(), auditLog: model(), $queryRaw: vi.fn(), $executeRaw: vi.fn(), $transaction: vi.fn() };
});
vi.mock("@/server/db", () => ({ db }));
const { NETWORKS } = await import("@/networks");
const { toLogLine, withoutSecrets } = await import("@/server/log");
const { manageQueue, WORKER_NAMES, WORKERS } = await import("@/server/queues");
const { alertQuery } = await import("@/server/services/overview");
const { unitsWorth } = await import("@/server/services/store");
const { balanceAlert, significant, tokenAlert } = await import("@/server/services/verify");
const { walletQuery, walletWhere } = await import("@/server/services/wallets");
const { ALERT_TYPES, settingsSchema } = await import("@/server/settings");
const { reactivationStep } = await import("@/worker/reactivation");
const { cutoff, maintenanceStep } = await import("@/worker/steps");

const dec = (v: bigint | string) => new Prisma.Decimal(v.toString());
const row = (over: Partial<Wallet> = {}) => ({ balance: dec(10n ** 8n), lastActivityAt: new Date("2015-01-01"), spendClass: "ANCIENT", classification: "ANCIENT", ...over }) as Wallet;
const btc = { id: 1, key: "bitcoin", symbol: "BTC", decimals: 8 };
const none = { alertMinPercent: 0, alertMinEur: 0 };
const quiet = { lastIncomingAt: null, lastOutgoingAt: null } as HistoryReading;
beforeEach(() => { vi.resetAllMocks(); });

describe("settings", () => {
  it("keeps what is already stored valid and adds nothing that changes behaviour", () => {
    const s = settingsSchema.parse({ minBalanceEur: 100, recheckDays: 14 });
    expect(s).toMatchObject({ every: {}, concurrency: {}, alertTypes: [...ALERT_TYPES], alertMinPercent: 0, alertMinEur: 0, retention: { alerts: 0, scores: 0, usage: 0, audit: 0 } });
  });
  it("refuses a pace outside the limits of each worker and forgets unknown workers", () => {
    expect(settingsSchema.parse({ every: { indexer: 10, oldWorker: 3 } }).every).toEqual({ indexer: 10 });
    for (const every of [{ indexer: 1 }, { price: 60 }, { discovery: 90_000 }, { balance: 2.5 }]) expect(settingsSchema.safeParse({ every }).success).toBe(false);
    for (const n of [0, 21]) expect(settingsSchema.safeParse({ concurrency: { balance: n } }).success).toBe(false);
  });
  it("has a normal pace inside the limits for every worker", () => {
    for (const n of WORKER_NAMES) { const w = WORKERS[n]; expect(w.everyMs >= w.minMs && w.everyMs <= w.maxMs, n).toBe(true); }
  });
  it("keeps everything or at least a month", () => {
    const keep = (alerts: number) => settingsSchema.safeParse({ retention: { alerts, scores: 0, usage: 0, audit: 0 } }).success;
    expect([0, 29, 30, 4000].map(keep)).toEqual([true, false, true, false]);
  });
});

describe("alerts about balances", () => {
  const limits = (alertMinPercent: number, alertMinEur: number) => ({ alertMinPercent, alertMinEur });
  it("applies either limit with integers", () => {
    const c = { before: 10n ** 30n, now: 10n ** 30n + 10n ** 28n }; // exactly 1 %
    expect(significant(c, 18, "1", none)).toBe(true);
    expect(significant(c, 18, null, limits(1, 0))).toBe(true);
    expect(significant(c, 18, null, limits(1.01, 0))).toBe(false);
    expect(significant({ before: 10n ** 8n, now: 0n }, 8, "40000", limits(0, 40000))).toBe(true);
    expect(significant({ before: 10n ** 8n, now: 1n }, 8, "40000", limits(0, 40000))).toBe(false);
    expect(significant({ before: 10n ** 8n, now: 1n }, 8, "40000", limits(90, 40000))).toBe(true);
  });
  it("counts any funds in an empty wallet as a change, and no change as nothing", () => {
    expect(significant({ before: 0n, now: 1n }, 8, "1", limits(50, 0))).toBe(true);
    expect(significant({ before: 5n, now: 5n }, 8, null, limits(50, 50))).toBe(false);
  });
  it("does not hide a movement whose value is unknown", () => expect(significant({ before: 5n, now: 4n }, 8, null, limits(0, 1000))).toBe(true));
  it("reports an undated change with its amount", () => {
    const [a] = balanceAlert(btc, row(), quiet, row().lastActivityAt, { before: 3n * 10n ** 8n, now: 10n ** 8n }, none, "40000");
    expect(a).toMatchObject({ type: "BALANCE_CHANGE", data: { previousBalance: "3", balance: "1" } });
    expect(a.message).toContain("down by 2 BTC");
    expect(a.message).not.toContain("owner");
  });
  it("never reads an increase as the return of the owner", () => {
    const [a] = balanceAlert(btc, row(), quiet, null, { before: 0n, now: 10n ** 8n }, none, "40000");
    expect(a.message).toContain("does not show that its owner has returned");
    const [t] = tokenAlert(row(), [{ symbol: "USDC", decimals: 6, before: 0n, now: 5_000_000n, price: "0.9" }], none);
    expect(t.message).toContain("+5 USDC");
    expect(t.message).toContain("does not show that its owner has returned");
  });
  it("leaves a change out when a dated transaction already explains it", () => {
    const up = { before: 1n, now: 2n, since: new Date("2026-01-01") };
    const h = (lastIncomingAt: string) => ({ ...quiet, lastIncomingAt: new Date(lastIncomingAt) });
    const w = row({ lastActivityAt: new Date("2026-02-01") });
    expect(balanceAlert(btc, w, h("2026-02-01"), w.lastActivityAt, up, none, "1")).toEqual([]);
    expect(balanceAlert(btc, w, h("2025-12-31"), w.lastActivityAt, up, none, "1")).toHaveLength(1);
    // A receipt does not explain that funds left.
    expect(balanceAlert(btc, w, h("2026-02-01"), w.lastActivityAt, { ...up, now: 0n }, none, "1")).toHaveLength(1);
  });
  it("stays silent when nothing changed", () => {
    expect(balanceAlert(btc, row(), quiet, row().lastActivityAt, null, none, "1")).toEqual([]);
    expect(tokenAlert(row(), [], none)).toEqual([]);
  });
  it("puts the tokens of one analysis in one alert and leaves small ones out", () => {
    const t = (symbol: string, before: bigint, now: bigint) => ({ symbol, decimals: 6, before, now, price: "1" });
    const [a, ...rest] = tokenAlert(row(), [t("AAA", 100_000_000n, 0n), t("BBB", 100_000_000n, 100_000_100n)], limits(0, 10));
    expect(rest).toHaveLength(0);
    expect(a).toMatchObject({ type: "TOKEN_MOVEMENT", data: { tokens: [{ symbol: "AAA", before: "100", now: "0" }] } });
    expect(a.message).toBe("Token balance changed since the last analysis: -100 AAA.");
  });
  it("ignores filters it does not know", () => expect(alertQuery.parse({ type: "X", page: "-2", unread: "0" })).toMatchObject({ type: undefined, page: 1, size: 100, unread: false }));
});

describe("total received filter", () => {
  it("converts euros to base units, up for the minimum and down for the maximum", () => {
    expect(unitsWorth(100, 8, "40000", "up")).toBe(250_000n);
    expect([unitsWorth(1, 8, "3", "up"), unitsWorth(1, 8, "3", "down")]).toEqual([33_333_334n, 33_333_333n]);
    expect(unitsWorth(0, 8, "3", "up")).toBe(0n);
    expect(unitsWorth(1e9, 8, "0.05", "down")).toBe(2_000_000_000_000_000_000n);
  });
  const nets = [{ id: 1, key: "bitcoin", decimals: 8 }, { id: 2, key: "ethereum", decimals: 18 }];
  it("asks only the networks that have the figure", async () => {
    db.blockchainNetwork.findMany.mockResolvedValue(nets);
    db.tokenPrice.findFirst.mockResolvedValue({ eur: dec("40000"), usd: dec("44000"), at: new Date() });
    const where = JSON.stringify(await walletWhere(walletQuery.parse({ minReceivedEur: "100" })));
    expect(where).toContain('{"OR":[{"networkId":1,"totalReceived":{"gte":"250000"}}]}');
    expect(JSON.stringify(await walletWhere(walletQuery.parse({ minReceivedEur: "100", network: "ethereum" })))).toContain('{"OR":[]}');
  });
  it("changes nothing when it is not used", async () => {
    db.blockchainNetwork.findMany.mockResolvedValue(nets);
    expect(JSON.stringify(await walletWhere(walletQuery.parse({ network: "bitcoin" })))).not.toContain("totalReceived");
    expect(db.tokenPrice.findFirst).not.toHaveBeenCalled();
  });
});

describe("reactivation", () => {
  const turns = NETWORKS.find((n) => !n.followsBlocks)!;
  const net = { id: 7, key: turns.key, symbol: "X", decimals: 8 } as BlockchainNetwork;
  const adapter = (funds: Record<string, bigint>) => ({ balanceBatch: 2, balances: vi.fn(async (as: string[]) => new Map(as.filter((a) => a in funds).map((a) => [a, { balance: funds[a], totalReceived: null, txCount: null }]))) }) as unknown as ChainAdapter;
  it("leaves networks that follow blocks alone", async () => {
    const a = adapter({});
    expect(await reactivationStep({ ...net, key: "bitcoin" }, a)).toHaveProperty("skipped");
    expect(a.balances).not.toHaveBeenCalled();
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
  it("stops after two batches and counts what changed", async () => {
    db.tokenPrice.findFirst.mockResolvedValue({ eur: dec("1"), usd: dec("1"), at: new Date() });
    const w = (id: bigint, address: string) => ({ id, address, balance: dec(5n), hours: 30.4 });
    db.$queryRaw.mockResolvedValueOnce([w(1n, "a"), w(2n, "b")]).mockResolvedValue([w(3n, "c"), w(4n, "refused")]);
    const a = adapter({ a: 5n, b: 4n, c: 0n });
    expect(await reactivationStep(net, a)).toEqual({ checked: 4, moved: 2, oldestHours: 30 });
    expect(a.balances).toHaveBeenCalledTimes(2);
    const saved = db.walletBalance.createMany.mock.calls.flatMap(([c]) => c.data.map((d: { walletId: bigint }) => d.walletId));
    expect(saved).toEqual([2n, 3n]);
  });
  it("does not need a price to fail quietly", async () => expect(await reactivationStep(net, adapter({}))).toEqual({ skipped: "no price yet" }));
});

describe("cleaning", () => {
  it("only expired sessions while nothing is configured", async () => {
    db.session.deleteMany.mockResolvedValue({ count: 3 });
    expect(await maintenanceStep()).toEqual({ alerts: 0, scores: 0, audits: 0, usage: 0, sessions: 3 });
    expect(db.$executeRaw).not.toHaveBeenCalled();
    expect(db.providerUsage.deleteMany).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });
  it("works in groups, never touches blocks, wallets or balances, and leaves a record", async () => {
    db.setting.findUnique.mockResolvedValue({ value: { retention: { alerts: 30, scores: 90, usage: 30, audit: 365 } } });
    db.session.deleteMany.mockResolvedValue({ count: 0 });
    db.providerUsage.deleteMany.mockResolvedValue({ count: 2 });
    db.$executeRaw.mockResolvedValueOnce(5000).mockResolvedValue(1);
    expect(await maintenanceStep()).toMatchObject({ alerts: 5001, scores: 1, audits: 1, usage: 2 });
    const tables = new Set(db.$executeRaw.mock.calls.map(([sql]) => /DELETE FROM "(\w+)"/.exec(sql.join("?"))![1]));
    expect([...tables]).toEqual(["Alert", "WalletDormancyScore", "AuditLog"]);
    expect(db.auditLog.create).toHaveBeenCalledOnce();
  });
  it("counts days back, and 0 is for ever", () => {
    expect(cutoff(0, new Date())).toBeNull();
    expect(cutoff(30, new Date("2026-12-31T00:00:00Z"))).toEqual(new Date("2026-12-01T00:00:00Z"));
  });
});

describe("queues", () => {
  it("repeats each request of a person once, with all its attempts, and leaves scheduled runs", async () => {
    const job = (walletId?: string, repeatJobKey?: string) => ({ data: walletId ? { walletId } : {}, repeatJobKey, retry: vi.fn(), remove: vi.fn() });
    const [a, again, b, scheduled] = [job("1"), job("1"), job("2"), job(undefined, "analysis:bitcoin")];
    vi.stubGlobal("dwQueues", new Map([["analysis", { getFailed: async () => [a, again, b, scheduled] }]]));
    expect(await manageQueue("analysis", "retry")).toEqual({ retried: 2 });
    for (const j of [a, b]) expect(j.retry).toHaveBeenCalledWith("failed", { resetAttemptsMade: true });
    expect(again.remove).toHaveBeenCalledOnce();
    for (const f of [scheduled.retry, scheduled.remove]) expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("kept log lines", () => {
  it("hide keys, passwords and the path of addresses", () => {
    expect(withoutSecrets("failed https://node.example/v2/abcdef123456?x=1 now", {})).toBe("failed https://node.example now");
    expect(withoutSecrets("redis://:pass@127.0.0.1:6390/0", {})).toBe("redis://127.0.0.1:6390");
    expect(withoutSecrets("sent abcdefgh-key", { COINGECKO_API_KEY: "abcdefgh-key" })).toBe("sent [hidden]");
    expect(withoutSecrets("Invalid project id 0123456789abcdef0123", { ETH_RPC_URL: "https://node.example/v2/0123456789abcdef0123" })).toBe("Invalid project id [hidden]");
    expect(withoutSecrets("wrong pass-word-1 for dormantwallet", { DATABASE_URL: "postgresql://dw:pass-word-1@127.0.0.1:5432/dormantwallet?x=1" })).toBe("wrong [hidden] for dormantwallet");
    expect(withoutSecrets("apikey=abc123, token: zzz", {})).toBe("apikey=[hidden], token: [hidden]");
  });
  it("keep what is needed to understand the problem", () => {
    expect(toLogLine(JSON.stringify({ level: 40, time: 5, provider: "eth-own", pauseSeconds: 30, msg: "provider paused" }), {})).toEqual({ at: 5, level: "warn", message: "provider paused", detail: "provider: eth-own · pauseSeconds: 30" });
    expect(toLogLine(JSON.stringify({ level: 60, time: 5, err: { message: "boom", stack: "long" }, msg: "could not start" }), {})).toMatchObject({ level: "fatal", detail: "error: boom" });
    expect(toLogLine("not json", {})).toBeNull();
  });
});
