import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChainAdapter, HistoryReading, ScannedBlock } from "@/server/adapters/types";
import { ProviderUnavailable } from "@/server/providers/client";

if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("Integration tests only run on a database whose name ends in _test");
const { db } = await import("@/server/db");
const { redis } = await import("@/server/redis");
const { saveSettings, settingsSchema } = await import("@/server/settings");
const steps = await import("@/worker/steps");
const { reactivationStep } = await import("@/worker/reactivation");
const { analyseWallet, saveBalances } = await import("@/server/services/verify");
const { alertPage, alertQuery, databaseDetail, dashboard } = await import("@/server/services/overview");
const { listWallets, walletQuery } = await import("@/server/services/wallets");
const { NETWORKS } = await import("@/networks");
const { traceJob } = await import("@/worker/trace");
const { traceRows, viewAddress, viewTrace } = await import("@/server/tracer/view");

const day = (s: string) => new Date(`${s}T00:00:00Z`);
let net: Awaited<ReturnType<typeof db.blockchainNetwork.create>>;
const E8 = 100_000_000n;

/** A tiny chain: block h pays address "w<h>" and "shared". */
class Chain implements ChainAdapter {
  key = "bitcoin"; confirmations = 0; blockBatch = 2; balanceBatch = 10; historyBatch = 4; firstStep = 4; blocksPerYear = 0;
  top = 9; read: number[] = []; failAt = -1; down = false;
  funds = new Map<string, bigint>();
  hist: Partial<HistoryReading> = {};
  live?: ScannedBlock;
  normalize(a: string) { return a; }
  async tip() { return this.top; }
  async blocks(hs: number[]) {
    if (this.down) throw new ProviderUnavailable("down");
    return hs.map((h) => {
      if (h === this.failAt) throw new Error("boom");
      this.read.push(h);
      return this.live?.height === h ? this.live : { height: h, hash: `h${h}`, time: new Date(Date.UTC(2012, 0, 1 + h)), txCount: 1, unaddressed: 0, source: "fake", participants: [{ address: `w${h}`, tx: `t${h}` }, { address: "shared", tx: `t${h}` }] };
    });
  }
  async balances(as: string[]) { return new Map(as.map((a) => [a, { balance: this.funds.get(a) ?? 0n, totalReceived: this.funds.get(a) ?? 0n, txCount: 1 }])); }
  async history(): Promise<HistoryReading> {
    return { kind: "ACCOUNT", movements: [{ hash: "in", height: 1, time: day("2012-01-02"), direction: "IN", amount: E8 }], firstActivityAt: day("2012-01-02"), lastIncomingAt: day("2012-01-02"), lastOutgoingAt: null, neverSpent: true, complete: true, reconciled: true, notes: [], ...this.hist };
  }
}

beforeEach(async () => {
  await db.$executeRawUnsafe('TRUNCATE "BlockchainNetwork", "Setting", "User" RESTART IDENTITY CASCADE');
  net = await db.blockchainNetwork.create({ data: { key: "bitcoin", name: "Bitcoin", symbol: "BTC", decimals: 8, model: "UTXO", priceId: "bitcoin", implemented: true, enabled: true } });
  await db.tokenPrice.create({ data: { networkId: net.id, eur: "40000", usd: "44000", source: "test" } });
});
afterAll(async () => { await db.$disconnect(); redis().disconnect(); });
const fresh = () => db.blockchainNetwork.findUniqueOrThrow({ where: { id: net.id } });
const wallet = (address: string) => db.wallet.findUniqueOrThrow({ where: { networkId_address: { networkId: net.id, address } } });

describe("historical scan", () => {
  it("covers the chain over several passes, without repeating blocks or addresses", async () => {
    const c = new Chain();
    for (let i = 0; i < 6; i++) await steps.indexerStep(await fresh(), c);
    expect([...c.read].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await db.wallet.count()).toBe(11);
    const shared = await wallet("shared");
    expect(shared.seenFirstAt).toEqual(day("2012-01-01"));
    expect(shared.seenLastAt).toEqual(day("2012-01-10"));
    const jobs = await db.scanJob.findMany();
    expect(jobs.every((j) => j.status === "COMPLETED" && j.blocksDone === j.blocksTotal)).toBe(true);
    expect(await steps.indexerStep(await fresh(), c)).toEqual({ skipped: "no scan to run" });
  });
  it("resumes after a failure exactly where it stopped", async () => {
    const c = new Chain();
    const job = await db.scanJob.create({ data: { networkId: net.id, fromHeight: 0, toHeight: 9, step: 1, blocksTotal: 10, checkpoint: { create: { nextHeight: 0 } } } });
    c.failAt = 4;
    await expect(steps.indexerStep(net, c)).rejects.toThrow("boom");
    expect((await db.scanCheckpoint.findUniqueOrThrow({ where: { jobId: job.id } })).nextHeight).toBe(4);
    expect(await db.blockchainBlock.count()).toBe(4);
    c.failAt = -1;
    c.read = [];
    await steps.indexerStep(net, c);
    expect(c.read).toEqual([4, 5, 6, 7, 8, 9]);
    expect(await db.scanJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: "COMPLETED", blocksDone: 10, newWallets: 11, failures: 1 });
  });
  it("does not blame the scan when the provider is down", async () => {
    const c = new Chain();
    c.down = true;
    await expect(steps.indexerStep(net, c)).rejects.toThrow("down");
    expect((await db.scanJob.findFirstOrThrow()).failures).toBe(0);
  });
});

describe("balances, classification and alerts", () => {
  async function index(c: Chain) {
    await saveSettings(settingsSchema.parse({ autopilot: false }));
    await db.scanJob.create({ data: { networkId: net.id, fromHeight: 0, toHeight: 2, step: 1, blocksTotal: 3, checkpoint: { create: { nextHeight: 0 } } } });
    await steps.indexerStep(net, c);
    await steps.balanceStep(net, c);
    await steps.analysisStep(net, c);
  }
  it("values and analyses only wallets above the minimum", async () => {
    const c = new Chain();
    c.funds.set("w1", E8).set("w2", 1000n);
    await index(c);
    expect(await wallet("w1")).toMatchObject({ classification: "ANCIENT", confidence: "HIGH", neverSpent: true });
    expect((await wallet("w1")).valueEur!.toFixed(2)).toBe("40000.00");
    expect(await wallet("w2")).toMatchObject({ classification: "UNASSESSED" });
    expect((await wallet("w2")).valueEur!.toFixed(2)).toBe("0.40");
    expect(await db.walletBalance.count()).toBe(2);
    expect(await db.walletActivity.count()).toBe(1);
    expect(await db.alert.count()).toBe(0);
    await steps.analysisStep(net, c);
    expect(await db.walletDormancyScore.count()).toBe(1);
  });
  it("keeps all digits of an 18-decimal balance", async () => {
    await db.blockchainNetwork.update({ where: { id: net.id }, data: { decimals: 18 } });
    net = await fresh();
    const c = new Chain();
    c.funds.set("w1", 123456789012345678901234567n);
    await index(c);
    expect((await wallet("w1")).balance!.toFixed(0)).toBe("123456789012345678901234567");
  });
  it("raises an alert when a dormant wallet appears in a new block and has spent", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    const t = new Date(Date.now() - 60_000);
    c.top = 100;
    c.live = { height: 100, hash: "x", time: t, txCount: 1, unaddressed: 0, source: "fake", participants: [{ address: "w1", tx: "new" }, { address: "stranger", tx: "new" }] };
    await steps.discoveryStep(await fresh(), c);
    expect(await db.wallet.count({ where: { address: "stranger" } })).toBe(0);
    c.funds.set("w1", 0n);
    c.hist = { lastOutgoingAt: t, neverSpent: false };
    await steps.balanceStep(net, c);
    await steps.analysisStep(net, c);
    expect(await db.alert.findMany()).toMatchObject([{ type: "REACTIVATED" }]);
    expect(await wallet("w1")).toMatchObject({ classification: "ACTIVE", spendClass: "ACTIVE" });
    expect((await fresh()).followHeight).toBe(101);
  });
  it("says that a receipt does not prove the owner is back", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    c.funds.set("w1", 2n * E8);
    c.hist = { lastIncomingAt: new Date() };
    await db.wallet.updateMany({ data: { balanceCheckedAt: null } });
    await steps.balanceStep(net, c);
    await steps.analysisStep(net, c);
    const [a, ...rest] = await db.alert.findMany();
    expect(rest).toHaveLength(0);
    expect(a.type).toBe("INCOMING");
    expect(a.message).toContain("does not show that its owner has returned");
  });
  it("stays silent about wallets that were already active", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    c.hist = { lastOutgoingAt: new Date(Date.now() - 9e6), neverSpent: false };
    await index(c);
    c.hist = { lastOutgoingAt: new Date(), neverSpent: false };
    await db.wallet.updateMany({ data: { historyCheckedAt: null } });
    await steps.analysisStep(net, c);
    expect(await db.alert.count()).toBe(0);
  });
  it("reads dormant wallets that moved first and busy ones last, but not for ever", async () => {
    const c = new Chain();
    for (const w of ["w0", "w1", "w2", "shared"]) c.funds.set(w, E8);
    await index(c);
    const recent = new Date(Date.now() - 9e6);
    const old = new Date(Date.now() - 60 * 86_400_000);
    const set = (address: string, data: object) => db.wallet.updateMany({ where: { address }, data: { historyCheckedAt: null, ...data } });
    await set("w0", { spendClass: "ACTIVE", lastActivityAt: recent });
    await set("w1", { spendClass: "UNASSESSED", classification: "UNASSESSED" });
    await set("w2", { spendClass: "ANCIENT", seenLastAt: recent });
    await set("shared", { spendClass: "ACTIVE", lastActivityAt: old, seenLastAt: new Date() });
    const order: string[] = [];
    c.historyBatch = 1;
    const plain = c.history.bind(c);
    c.history = async (address?: string) => { order.push(address!); return plain(); };
    await steps.analysisStep(net, c);
    expect(order).toEqual(["w2", "shared", "w1", "w0"]);
  });
  it("never calls a wallet dormant by an old sighting when something newer may exist", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    c.hist = { firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null, neverSpent: null, complete: false, maybeNewer: true, movements: [] };
    await index(c);
    expect(await wallet("w1")).toMatchObject({ classification: "UNASSESSED", spendClass: "UNASSESSED", score: null, lastActivityAt: null });
  });
  it("reclassifies when thresholds change", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    await saveSettings(settingsSchema.parse({ thresholds: { dormant: 5, long: 10, deep: 12, ancient: 50 } }));
    await steps.dormancyStep(day("2026-12-15"));
    expect((await wallet("w1")).classification).toBe("DEEP_DORMANT");
  });
  it("raises an alert when a token balance changes, not the first time it is read", async () => {
    const token = await db.token.create({ data: { networkId: net.id, contract: "c", symbol: "TOK", name: "Test", decimals: 2, priceEur: "1" } });
    const c = new Chain();
    c.funds.set("w1", E8);
    const read = async (amount: bigint) => {
      c.hist = { tokens: [{ contract: "c", amount }] };
      await db.wallet.updateMany({ where: { address: "w1" }, data: { historyCheckedAt: null } });
      await steps.analysisStep(net, c);
    };
    await index(c);
    await read(50_000n);
    await read(50_000n);
    expect(await db.alert.count()).toBe(0);
    await read(20_000n);
    expect(await db.alert.findMany()).toMatchObject([{ type: "TOKEN_MOVEMENT", message: "Token balance changed since the last analysis: -300 TOK." }]);
    expect(await db.walletBalance.count({ where: { tokenId: token.id } })).toBe(2);
    // Below the configured size, and then with the type turned off.
    await saveSettings(settingsSchema.parse({ autopilot: false, alertMinPercent: 50 }));
    await read(19_900n);
    await saveSettings(settingsSchema.parse({ autopilot: false, alertTypes: ["REACTIVATED"] }));
    await read(0n);
    expect(await db.alert.count()).toBe(1);
  });
  it("reports a change of balance that the source cannot date, once", async () => {
    const c = new Chain();
    c.funds.set("w1", 2n * E8);
    await index(c);
    c.funds.set("w1", E8);
    for (let i = 0; i < 2; i++) {
      await db.wallet.updateMany({ where: { address: "w1" }, data: { balanceCheckedAt: null, historyCheckedAt: null } });
      await steps.balanceStep(net, c);
      await steps.analysisStep(net, c);
    }
    const [a, ...rest] = await db.alert.findMany();
    expect(rest).toHaveLength(0);
    expect(a).toMatchObject({ type: "BALANCE_CHANGE", data: { previousBalance: "2", balance: "1" } });
  });
  it("raises one alert when two analyses of the same wallet overlap", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    c.hist = { lastOutgoingAt: new Date(), neverSpent: false, tokens: [] };
    // "Verify now" while the worker is already reading the same wallet: both start from the same record.
    let open!: () => void;
    const both = new Promise<void>((r) => { open = r; });
    let readers = 0;
    const plain = c.history.bind(c);
    c.history = async () => { if (++readers === 2) open(); await both; return plain(); };
    const { id } = await wallet("w1");
    const s = settingsSchema.parse({});
    await Promise.all([analyseWallet(net, c, id, s), analyseWallet(net, c, id, s, { exact: true })]);
    expect(await db.alert.findMany()).toMatchObject([{ type: "REACTIVATED" }]);
  });
  it("does not report again a receipt whose balance arrived later", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    c.hist = { lastIncomingAt: new Date() };
    await db.wallet.updateMany({ data: { historyCheckedAt: null } });
    await steps.analysisStep(net, c);
    c.funds.set("w1", 2n * E8);
    await db.wallet.updateMany({ data: { balanceCheckedAt: null } });
    await steps.balanceStep(net, c);
    await steps.analysisStep(net, c);
    expect(await db.alert.findMany()).toMatchObject([{ type: "INCOMING" }]);
  });
  it("keeps a wallet in the queue when its balance moves during the analysis", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    const w = await wallet("w1");
    await db.wallet.update({ where: { id: w.id }, data: { historyCheckedAt: null } });
    const plain = c.history.bind(c);
    c.history = async () => { await saveBalances(net, [w], new Map([["w1", { balance: 0n, totalReceived: E8, txCount: 2 }]]), { eur: "40000", usd: "44000" }); return plain(); };
    await analyseWallet(net, c, w.id, settingsSchema.parse({}));
    expect((await wallet("w1")).historyCheckedAt).toBeNull();
    c.history = plain;
    c.hist = { lastOutgoingAt: new Date(), neverSpent: false };
    await steps.analysisStep(net, c);
    expect((await db.alert.findMany()).map((a) => a.type)).toEqual(["REACTIVATED"]);
    expect((await wallet("w1")).historyCheckedAt).not.toBeNull();
  });
  it("filters and marks alerts", async () => {
    const w = await db.wallet.create({ data: { networkId: net.id, address: "a1", seenFirstAt: day("2012-01-01"), seenLastAt: day("2012-01-01") } });
    await db.alert.createMany({ data: [{ walletId: w.id, type: "INCOMING", message: "1", data: {}, readAt: new Date() }, { walletId: w.id, type: "REACTIVATED", message: "2", data: {} }, { walletId: w.id, type: "INCOMING", message: "3", data: {} }] });
    const total = async (o: object) => (await alertPage(alertQuery.parse(o))).total;
    expect([await total({}), await total({ type: "INCOMING" }), await total({ unread: "1" }), await total({ network: "bitcoin", type: "INCOMING", unread: "1" }), await total({ network: "ethereum" })]).toEqual([3, 2, 2, 1, 0]);
    expect((await alertPage(alertQuery.parse({ size: 2, page: 2 }))).items).toHaveLength(1);
  });
});

describe("networks whose blocks are not followed", () => {
  it("notices by itself that a dormant wallet spent", async () => {
    const key = NETWORKS.find((n) => !n.followsBlocks)!.key;
    net = await db.blockchainNetwork.update({ where: { id: net.id }, data: { key } });
    await saveSettings(settingsSchema.parse({ autopilot: false }));
    const c = new Chain();
    c.key = key;
    c.funds.set("w1", E8);
    await db.scanJob.create({ data: { networkId: net.id, fromHeight: 0, toHeight: 2, step: 1, blocksTotal: 3, checkpoint: { create: { nextHeight: 0 } } } });
    await steps.indexerStep(net, c);
    await steps.balanceStep(net, c);
    await steps.analysisStep(net, c);
    expect(await reactivationStep(net, c)).toHaveProperty("skipped"); // checked a moment ago
    c.funds.set("w1", E8 / 2n);
    c.hist = { lastOutgoingAt: new Date(), neverSpent: false };
    await db.wallet.updateMany({ data: { balanceCheckedAt: new Date(Date.now() - 5 * 3_600_000) } });
    expect(await reactivationStep(net, c)).toEqual({ checked: 1, moved: 1, oldestHours: 5 });
    await steps.analysisStep(net, c);
    expect(await db.alert.findMany()).toMatchObject([{ type: "REACTIVATED" }]);
  });
});

describe("administration", () => {
  it("filters by total received at today's price", async () => {
    const base = { networkId: net.id, seenFirstAt: day("2012-01-01"), seenLastAt: day("2012-01-01"), balance: "0", valueEur: "0" };
    await db.wallet.createMany({ data: [{ ...base, address: "small", totalReceived: "249999" }, { ...base, address: "exact", totalReceived: "250000" }, { ...base, address: "unknown" }] });
    const r = await listWallets(walletQuery.parse({ status: "all", minReceivedEur: "100" }));
    expect(r.items.map((w) => w.address)).toEqual(["exact"]);
    expect(r.total).toBe(1);
    expect((await listWallets(walletQuery.parse({ status: "all", maxReceivedEur: "100" }))).total).toBe(2);
    expect((await listWallets(walletQuery.parse({ status: "all", q: "sma" }))).items.map((w) => w.address)).toEqual(["small"]);
  });
  it("cleans only what retention says and keeps the last score of each wallet", async () => {
    const w = await db.wallet.create({ data: { networkId: net.id, address: "a1", seenFirstAt: day("2012-01-01"), seenLastAt: day("2012-01-01") } });
    const score = { walletId: w.id, score: 1, classification: "ANCIENT" as const, components: [], methodVersion: 1 };
    await db.walletDormancyScore.createMany({ data: [{ ...score, at: day("2020-01-01") }, { ...score, at: day("2021-01-01") }] });
    const alert = { walletId: w.id, type: "INCOMING" as const, message: "", data: {}, createdAt: day("2020-01-01") };
    await db.alert.createMany({ data: [{ ...alert, readAt: day("2020-01-02") }, alert] });
    await steps.maintenanceStep();
    expect([await db.walletDormancyScore.count(), await db.alert.count()]).toEqual([2, 2]);
    await saveSettings(settingsSchema.parse({ retention: { alerts: 30, scores: 30, usage: 0, audit: 0 } }));
    expect(await steps.maintenanceStep()).toMatchObject({ alerts: 1, scores: 1 });
    expect((await db.walletDormancyScore.findFirstOrThrow()).at).toEqual(day("2021-01-01"));
    expect((await db.alert.findFirstOrThrow()).readAt).toBeNull();
    expect(await db.auditLog.count({ where: { action: "maintenance.clean" } })).toBeGreaterThan(0);
  });
  it("answers the dashboard and database health queries", async () => {
    // Redis is the real one: these figures must neither come from its cache nor end up in it.
    vi.spyOn(redis(), "get").mockResolvedValue(null);
    const set = vi.spyOn(redis(), "set").mockResolvedValue("OK");
    expect((await dashboard()).hourly).toHaveLength(24);
    const d = await databaseDetail();
    expect(d.tables.length).toBeGreaterThan(0);
    expect(d.maxConnections).toBeGreaterThan(0);
    expect(set).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});

describe("wallet tracer", () => {
  const pays = (tx: string, from: string | null, to: string, coins: bigint, d: string) => ({ tx, n: 0, at: day(d).getTime(), from, to, asset: "", amount: (coins * E8).toString(), kind: "NATIVE" as const });
  const shared = pays("t1", "F", "W", 3n, "2015-01-02");
  const chain: Record<string, ReturnType<typeof pays>[]> = { W: [shared, pays("t2", "G", "W", 1n, "2015-01-03"), pays("t3", "W", "X", 2n, "2020-01-01")], F: [shared, pays("t0", null, "F", 3n, "2014-01-01")], G: [pays("t9", "Z", "G", 1n, "2014-06-01")] };
  let asked: string[] = [], down = "";
  const read = async (_: string, a: string) => {
    if (a === down) throw new ProviderUnavailable("resting");
    asked.push(a);
    if (!chain[a]) throw new Error("boom");
    return { transfers: chain[a], together: [], txsRead: chain[a].length, txsTotal: chain[a].length, complete: true, fromStart: true, busy: false, notes: [] };
  };
  const start = async () => {
    asked = []; down = "";
    // The copy of the list is recent, so the test does not go out to the network.
    await db.setting.create({ data: { key: "tracer:ofac:bitcoin", value: { at: new Date().toISOString(), count: 1 } } });
    await db.knownAddress.create({ data: { networkId: net.id, address: "X", source: "OFAC", name: "On the OFAC sanctions list", kind: "SANCTIONED" } });
    return (await db.trace.create({ data: { networkId: net.id, address: "W", createdBy: "admin", opened: ["W"], running: "Waiting" } })).id;
  };
  const back = (id: number, hops: number) => ({ id, follow: { direction: "BACK" as const, hops, width: 3 } });

  it("follows the money back, continues after a pause and adds nothing to the wallet database", async () => {
    const id = await start();
    down = "G";
    await expect(traceJob(back(id, 1), false, read)).rejects.toThrow("resting");
    expect((await db.trace.findUniqueOrThrow({ where: { id } })).running).toMatch(/Waiting for a free source/);
    down = "";
    await traceJob(back(id, 1), false, read);
    expect(asked).toEqual(["W", "F", "G"]);
    const v = (await viewTrace(String(id), 0))!;
    expect(v).toMatchObject({ running: null, error: null, opened: 3 });
    expect(v.origins.map((o) => [o.address, o.reason, o.share])).toEqual([["new-coins", "MINED", 0.75], ["Z", "NOT_OPENED", 0.25]]);
    expect(v.findings.map((f) => f.key)).toEqual(expect.arrayContaining(["SANCTIONED", "MINED", "WOKE"]));
    expect((await traceRows(String(id)))!.rows).toHaveLength(5);
    expect(await viewAddress(String(id), "W")).toMatchObject({ received: { total: 2, eur: 160000 }, sent: { total: 1 } });
    // Not opened: only what the others say about it.
    expect(await viewAddress(String(id), "X")).toMatchObject({ about: null, received: { total: 1 }, known: { kind: "SANCTIONED" } });
    expect(await db.wallet.count()).toBe(0);
  });
  it("says what failed, and does not stay running when a source never comes back", async () => {
    const id = await start();
    await traceJob({ id, address: "NOWHERE" }, false, read);
    expect((await db.traceReading.findFirstOrThrow({ where: { address: "NOWHERE" } })).error).toBe("boom");
    down = "W";
    await expect(traceJob(back(id, 1), true, read)).rejects.toThrow();
    expect(await db.trace.findUniqueOrThrow({ where: { id } })).toMatchObject({ running: null, error: "Stopped: resting" });
    expect(await traceJob(back(id + 99, 1), false, read)).toEqual({ skipped: "deleted" });
  });
});
