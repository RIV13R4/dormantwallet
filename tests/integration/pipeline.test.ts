import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { ChainAdapter, HistoryReading, ScannedBlock } from "@/server/adapters/types";
import { ProviderUnavailable } from "@/server/providers/client";

if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? "")) throw new Error("Integration tests only run on a database whose name ends in _test");
const { db } = await import("@/server/db");
const { redis } = await import("@/server/redis");
const { saveSettings, settingsSchema } = await import("@/server/settings");
const steps = await import("@/worker/steps");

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
  it("reclassifies when thresholds change", async () => {
    const c = new Chain();
    c.funds.set("w1", E8);
    await index(c);
    await saveSettings(settingsSchema.parse({ thresholds: { dormant: 5, long: 10, deep: 12, ancient: 50 } }));
    await steps.dormancyStep(day("2026-12-15"));
    expect((await wallet("w1")).classification).toBe("DEEP_DORMANT");
  });
});
