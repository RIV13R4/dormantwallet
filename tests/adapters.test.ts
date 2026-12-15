import { describe, expect, it } from "vitest";
import { BitcoinAdapter } from "@/server/adapters/bitcoin";
import { EthereumAdapter } from "@/server/adapters/ethereum";
import { decodeBalances, encodeBalances } from "@/server/adapters/multicall";
import { ProviderRejected, ProviderUnavailable } from "@/server/providers/client";
import { FakeClient, off } from "./fake";

const ME = "1Me";
const T = 1_400_000_000;
const tx = (id: string, time: number, ins: [string, number][], outs: [string | undefined, number][]) => ({
  txid: id, status: { confirmed: true, block_height: 1, block_time: time },
  vin: ins.map(([a, v]) => ({ prevout: { scriptpubkey_address: a, value: v } })), vout: outs.map(([a, v]) => ({ scriptpubkey_address: a, value: v })),
});

describe("Bitcoin adapter", () => {
  it("collects inputs and outputs once and counts outputs without address", async () => {
    const big = new FakeClient("ex", () => [{ id: "h", height: 7, timestamp: T, tx_count: 4000 }]);
    const bci = new FakeClient("bci", () => ({ blocks: [{ hash: "orphan", main_chain: false, tx: [] }, { hash: "h", main_chain: true, time: T, tx: [
      { hash: "a", inputs: [{ prev_out: null }], out: [{ addr: "X", value: 1 }, { value: 0 }] },
      { hash: "b", inputs: [{ prev_out: { addr: "X", value: 1 } }], out: [{ addr: "Y", value: 1 }] }] }] }));
    const [b] = await new BitcoinAdapter(bci, [[big, "http://x"]]).blocks([7]);
    expect(b).toMatchObject({ height: 7, hash: "h", txCount: 2, unaddressed: 1, participants: [{ address: "X", tx: "a" }, { address: "Y", tx: "b" }] });
  });
  it("reads blocks from an explorer when the main source is down", async () => {
    const bci = off("bci");
    bci.up = false;
    const ex = new FakeClient("ex", (u) => (u.includes("/blocks/") ? [{ id: "h", height: 7, timestamp: T, tx_count: 1 }] : [tx("a", T, [["P", 2]], [["Q", 1]])]));
    const [b] = await new BitcoinAdapter(bci, [[ex, "http://x"]]).blocks([7]);
    expect(b.participants.map((p) => p.address)).toEqual(["P", "Q"]);
  });
  const paused = () => { const c = off("bci"); c.up = false; return c; };
  it("treats change as part of a spend and reconciles with the balance", async () => {
    const ex = new FakeClient("ex", () => [tx("spend", T + 100, [[ME, 100]], [["Z", 60], [ME, 30]]), tx("in", T, [["Z", 100]], [[ME, 100]])]);
    const h = await new BitcoinAdapter(paused(), [[ex, "http://x"]]).history(ME, { balance: 30n, totalReceived: 130n, txCount: 2 });
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: false });
    expect(h.movements.map((m) => [m.direction, m.amount])).toEqual([["OUT", -70n], ["IN", 100n]]);
    expect(h.lastIncomingAt).toEqual(new Date(T * 1000));
    expect(h.lastOutgoingAt).toEqual(new Date((T + 100) * 1000));
  });
  const bciTx = (hash: string, time: number, ins: [string, number][], outs: [string, number][]) => ({ hash, time, block_height: 9, inputs: ins.map(([addr, value]) => ({ prev_out: { addr, value } })), out: outs.map(([addr, value]) => ({ addr, value })) });
  it("reads several small wallets in one request, each with its own amounts", async () => {
    const bci = new FakeClient("bci", () => ({ addresses: [], txs: [bciTx("2", T + 9, [["A", 10]], [["B", 6], ["A", 3]]), bciTx("1", T, [["Z", 10]], [["A", 10]])] }));
    const a = new BitcoinAdapter(bci, [[off("ex"), "http://x"]]);
    const [x, y] = await Promise.all([a.history("A", { balance: 3n, totalReceived: 13n, txCount: 2 }), a.history("B", { balance: 6n, totalReceived: 6n, txCount: 1 })]);
    expect(bci.calls).toHaveLength(1);
    expect(x).toMatchObject({ complete: true, reconciled: true, neverSpent: false, lastOutgoingAt: new Date((T + 9) * 1000), lastIncomingAt: new Date(T * 1000) });
    expect(x.movements.map((m) => m.amount)).toEqual([-7n, 10n]);
    expect(y).toMatchObject({ complete: true, reconciled: true, neverSpent: true, lastOutgoingAt: null });
  });
  it("does not trust a shared answer that misses something", async () => {
    const ex = new FakeClient("ex", () => [tx("in", T, [["Z", 5]], [[ME, 5]])]);
    const bci = new FakeClient("bci", () => ({ addresses: [], txs: [] }));
    const h = await new BitcoinAdapter(bci, [[ex, "http://x"]]).history(ME, { balance: 5n, totalReceived: 5n, txCount: 1 });
    expect(ex.calls).toHaveLength(1);
    expect(h).toMatchObject({ complete: true, reconciled: true });
  });
  it("reads busy wallets from Blockchain.com while the explorers rest", async () => {
    const ex = off("ex");
    ex.up = false;
    const all = Array.from({ length: 120 }, (_, i) => bciTx(`t${i}`, T - i, [["Z", 1]], [[ME, 1]]));
    const bci = new FakeClient("bci", (u) => { const o = Number(u.split("offset=")[1] ?? 0); return { addresses: [{ n_tx: 120 }], txs: all.slice(o, o + 100) }; });
    const a = new BitcoinAdapter(bci, [[ex, "http://x"]]);
    expect(await a.history(ME, { balance: 120n, totalReceived: 121n, txCount: 120 })).toMatchObject({ complete: true, reconciled: true });
    bci.up = false;
    await expect(a.history(ME, { balance: 120n, totalReceived: 121n, txCount: 120 })).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it("uses the second history when early miner coins are missing from the explorer", async () => {
    const bci = new FakeClient("bci", () => ({ addresses: [{ n_tx: 60 }], txs: Array.from({ length: 60 }, (_, i) => bciTx(`cb${i}`, T + i, [], [[ME, 5_000_000_000]])) }));
    const h = await new BitcoinAdapter(bci, [[new FakeClient("ex", () => []), "http://x"]]).history(ME, { balance: 300_000_000_000n, totalReceived: 300_000_000_000n, txCount: 60 });
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: true, lastOutgoingAt: null });
    expect(h.notes[0]).toContain("Blockchain.com");
  });
  it("leaves the last spend empty when it was not found", async () => {
    let n = 0;
    const ex = new FakeClient("ex", () => Array.from({ length: 25 }, () => tx(`t${n}`, T - n++, [["Z", 1]], [[ME, 1]])));
    const h = await new BitcoinAdapter(off("bci"), [[ex, "http://x"]]).history(ME, { balance: 5n, totalReceived: 9n, txCount: 9999 });
    expect(h).toMatchObject({ complete: false, reconciled: false, lastOutgoingAt: null, firstActivityAt: null, neverSpent: false });
  });
  it("isolates an address that the source refuses", async () => {
    const bci = new FakeClient("bci", (u) => {
      const list = u.split("active=")[1].split("|");
      if (list.includes("bad")) throw new ProviderRejected("no", 400);
      return Object.fromEntries(list.map((a) => [a, { final_balance: 1, n_tx: 1, total_received: 1 }]));
    });
    expect([...(await new BitcoinAdapter(bci, []).balances(["a", "b", "bad", "c"])).keys()].sort()).toEqual(["a", "b", "c"]);
  });
});

const EME = `0x${"11".repeat(20)}`;
const OTHER = `0x${"22".repeat(20)}`;
type Req = { id: number; method: string; params: [string & { to?: string }, string] };
type Event = { h: number; nonce: number; balance: bigint; tx?: { hash: string; from: string; to: string; value: string } };
/** A node whose account state follows the given events. */
function node(events: Event[], opt: { code?: string; top?: number; tokens?: Record<string, bigint> } = {}) {
  const top = (opt.top ?? 1_000_000) + 12;
  const at = (h: number) => events.filter((e) => e.h <= h).at(-1) ?? { nonce: 0, balance: 0n };
  const hex = (n: number | bigint) => `0x${n.toString(16)}`;
  return new FakeClient("node", (_u, body) => (body as Req[]).map(({ id, method, params }) => {
    const h = Number(params[1]);
    const answers: Record<string, () => unknown> = {
      eth_getCode: () => opt.code ?? "0x", eth_blockNumber: () => hex(top), eth_call: () => `0x${(opt.tokens?.[params[0].to!] ?? 0n).toString(16).padStart(64, "0")}`,
      eth_getTransactionCount: () => hex(at(h).nonce), eth_getBalance: () => hex(at(h).balance),
      eth_getBlockByNumber: () => ({ number: params[0], hash: "b", timestamp: hex(Number(params[0]) * 10), miner: OTHER, transactions: events.filter((e) => e.h === Number(params[0]) && e.tx).map((e) => e.tx) }),
    };
    return { id, result: answers[method]() };
  }));
}
const eth = (n: FakeClient) => new EthereumAdapter([[n, "http://n"]], [[n, "http://n"]], 0);
const t = (h: number) => new Date(h * 10_000);
const now = (balance: bigint, txCount: number) => ({ balance, totalReceived: null, txCount });

describe("Multicall", () => {
  const word = (n: bigint | number) => n.toString(16).padStart(64, "0");
  it("encodes whole words and decodes balances in order", () => {
    expect((encodeBalances([EME, OTHER]).length - 10) % 64).toBe(0);
    const answer = `0x${word(32)}${word(2)}${word(64)}${word(192)}${[5n, 10n ** 30n].map((v) => word(1) + word(64) + word(32) + word(v)).join("")}`;
    expect(decodeBalances(answer, 2)).toEqual([5n, 10n ** 30n]);
    expect(() => decodeBalances("0x", 2)).toThrow();
  });
});

describe("Ethereum adapter", () => {
  it("ignores recipients of calls that move no ETH", async () => {
    const n = new FakeClient("n", (_u, b) => (b as Req[]).map((r) => ({ id: r.id, result: { number: "0x7", hash: "b", timestamp: "0x1", miner: "0xM", transactions: [{ hash: "1", from: "0xA", to: "0xB", value: "0x0" }, { hash: "2", from: "0xA", to: "0xC", value: "0x5" }], withdrawals: [{ address: "0xW" }] } })));
    const [b] = await eth(n).blocks([7]);
    expect(b.participants.map((p) => p.address)).toEqual(["0xa", "0xc", "0xm", "0xw"]);
  });
  it("locates first use, last spend and later receipt to the exact block", async () => {
    const n = node([{ h: 1234, nonce: 0, balance: 100n, tx: { hash: "in", from: OTHER, to: EME, value: "0x64" } }, { h: 50_001, nonce: 1, balance: 40n, tx: { hash: "out", from: EME, to: OTHER, value: "0x32" } }, { h: 700_003, nonce: 1, balance: 45n }]);
    const h = await eth(n).history(EME, now(45n, 1), true);
    expect(h).toMatchObject({ kind: "ACCOUNT", neverSpent: false, complete: true, reconciled: true, firstActivityAt: t(1234), lastOutgoingAt: t(50_001), lastIncomingAt: t(700_003) });
    expect(h.movements).toEqual([
      { hash: "block:700003", height: 700_003, time: t(700_003), direction: "IN", amount: 5n },
      { hash: "out", height: 50_001, time: t(50_001), direction: "OUT", amount: -60n },
      { hash: "in", height: 1234, time: t(1234), direction: "IN", amount: 100n },
    ]);
  });
  it("finds events at any position, including the edges", async () => {
    for (const at of [0, 1, 2, 9, 10, 11, 4999, 9998, 9999, 10_000]) {
      const h = await eth(node([{ h: at, nonce: 0, balance: 7n }], { top: 10_000 })).history(EME, now(7n, 0), true);
      expect(h.movements.map((m) => m.height)).toEqual([at]);
      expect(h).toMatchObject({ neverSpent: true, lastOutgoingAt: null });
    }
  });
  it("dates to the day in bulk, never earlier than the real event", async () => {
    const n = node([{ h: 100_000, nonce: 0, balance: 9n }, { h: 500_000, nonce: 1, balance: 5n }]);
    const h = await eth(n).history(EME, now(5n, 1));
    expect(h.movements).toEqual([]);
    for (const [found, real] of [[h.firstActivityAt, 100_000], [h.lastOutgoingAt, 500_000]] as const) {
      const late = found!.getTime() / 10_000 - real;
      expect(late).toBeGreaterThanOrEqual(0);
      expect(late).toBeLessThan(7200);
    }
    expect(n.calls.length).toBeLessThan(20);
  });
  it("waits instead of failing when nodes are over their allowance", async () => {
    const full = off("full");
    full.up = false;
    const pruned = new FakeClient("p", (_u, b) => (b as Req[]).map((r) => ({ id: r.id, error: { message: "pruned history unavailable" } })));
    await expect(new EthereumAdapter([[full, "http://f"], [pruned, "http://p"]], []).blocks([1])).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it("asks again only for the answers that were refused", async () => {
    const sizes: number[] = [];
    const n = new FakeClient("n", (_u, b) => {
      const list = b as Req[];
      sizes.push(list.length);
      return list.map((r, i) => (i % 2 ? { id: r.id, error: { message: "exceeded its compute units per second capacity" } } : { id: r.id, result: { number: r.params[0], hash: "b", timestamp: "0x1", miner: OTHER, transactions: [] } }));
    });
    expect((await new EthereumAdapter([[n, "http://n"]], [], 0, 0).blocks([5, 6, 7, 8])).map((b) => b.height)).toEqual([5, 6, 7, 8]);
    expect(sizes).toEqual([4, 2, 1]);
  });
  it("leaves the last receipt empty when only an older one exists", async () => {
    const h = await eth(node([{ h: 10, nonce: 0, balance: 100n }, { h: 20, nonce: 1, balance: 40n }])).history(EME, now(40n, 1), true);
    expect(h.lastIncomingAt).toBeNull();
    expect(h.notes.join()).toContain("not dated");
  });
  it("sets contracts apart but not delegated accounts", async () => {
    expect((await eth(node([], { code: "0x6001" })).history(EME, now(0n, 0), true)).kind).toBe("CONTRACT");
    expect((await eth(node([], { code: `0xef0100${"33".repeat(20)}` })).history(EME, now(0n, 0), true)).kind).toBe("ACCOUNT");
  });
  it("reads listed tokens apart from the native balance", async () => {
    const usdt = "0xdac17f958d2ee523a2206206994597c13d831ec7";
    const h = await eth(node([{ h: 5, nonce: 0, balance: 1n }], { tokens: { [usdt]: 2_500_000n } })).history(EME, now(1n, 0), true);
    expect(h.tokens!.filter((x) => x.amount > 0n)).toEqual([{ contract: usdt, amount: 2_500_000n }]);
  });
  it("moves on to the next node when one lacks the data", async () => {
    const pruned = new FakeClient("p", (_u, b) => (b as Req[]).map((r) => ({ id: r.id, error: { message: "pruned history unavailable" } })));
    const good = node([{ h: 5, nonce: 0, balance: 1n }]);
    const pool: [FakeClient, string][] = [[pruned, "http://p"], [good, "http://g"]];
    expect((await new EthereumAdapter(pool, pool, 0).history(EME, now(1n, 0), true)).firstActivityAt).toEqual(t(5));
  });
});
