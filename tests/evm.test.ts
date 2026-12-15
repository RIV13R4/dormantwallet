import { describe, expect, it } from "vitest";
import { BNB, bnb } from "@/server/chains/bnb";
import { POLYGON, polygon } from "@/server/chains/polygon";
import { EthereumAdapter } from "@/server/adapters/ethereum";
import { EvmAdapter, isReserved, type EvmConfig, type Node, type NodeOptions } from "@/server/adapters/evm";
import { ProviderRejected, ProviderUnavailable } from "@/server/providers/client";
import { countHeights } from "@/server/domain/passes";
import { NETWORKS } from "@/networks";
import { FakeClient, off } from "./fake";

const ME = `0x${"11".repeat(20)}`;
const OTHER = `0x${"22".repeat(20)}`;
const NULL = `0x${"0".repeat(40)}`;
const hex = (n: number | bigint) => `0x${n.toString(16)}`;
const word = (n: bigint | number) => n.toString(16).padStart(64, "0");
type Req = { id: number; method: string; params: [string & { to?: string }, string] };
type Event = { h: number; nonce: number; balance: bigint };
const TOP = 40_000_000;

/** A chain whose account follows the given events. `refuse` answers some calls with an error. */
function node(events: Event[], opt: { refuse?: (r: Req) => string | undefined; code?: string; top?: number } = {}) {
  const sizes: number[] = [];
  const methods: string[] = [];
  const at = (h: number) => events.filter((e) => e.h <= h).at(-1) ?? { nonce: 0, balance: 0n };
  const client = new FakeClient("node", (_u, body) => {
    const list = body as Req[];
    sizes.push(list.length);
    return list.map((r) => {
      methods.push(r.method);
      const message = opt.refuse?.(r);
      if (message) return { id: r.id, error: { message } };
      const h = Number(r.params[1]);
      const result = {
        eth_getCode: () => opt.code ?? "0x", eth_blockNumber: () => hex((opt.top ?? TOP) + 300), eth_call: () => `0x${word(0)}`,
        eth_getTransactionCount: () => hex(at(h).nonce), eth_getBalance: () => hex(at(h).balance),
        eth_getBlockByNumber: () => ({ number: r.params[0], hash: "b", timestamp: hex(2_000_000_000 + Number(r.params[0])), miner: NULL, transactions: [] }),
      }[r.method]!();
      return { id: r.id, result };
    });
  });
  return Object.assign(client, { sizes, methods });
}
const of = (n: FakeClient, o?: NodeOptions): Node => [n, "http://n", o];
const make = (config: EvmConfig, nodes: Node[], archives = nodes) => new EvmAdapter(config, nodes, archives, 0, 0);
const t = (h: number) => new Date((2_000_000_000 + h) * 1000);
const now = (balance: bigint) => ({ balance, totalReceived: null, txCount: null });
const archived = (r: Req) => (/Count|Balance/.test(r.method) ? "missing trie node" : undefined);

describe("BNB Chain and Polygon facts", () => {
  it("are ready but off, and their first pass reads about a thousand blocks", () => {
    for (const [c, tip] of [[BNB, 139_561_177], [POLYGON, 99_109_647]] as const) {
      expect(c.info).toMatchObject({ implemented: true, enabled: false, followsBlocks: false });
      const blocks = countHeights(0, tip - c.blocksPerYear, c.firstStep);
      expect(blocks).toBeGreaterThan(900);
      expect(blocks).toBeLessThan(1500);
    }
  });
  it("keep every source known, gentle and unique, and tokens in lower case", () => {
    const keys = NETWORKS.flatMap((n) => n.sources.map((s) => s.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const n of [BNB.info, POLYGON.info]) {
      for (const s of n.sources) { expect(s.minIntervalMs).toBeGreaterThanOrEqual(1000); expect(s.dailyQuota).toBeLessThanOrEqual(40_000); }
      for (const x of n.tokens) expect(x.contract).toMatch(/^0x[0-9a-f]{40}$/);
      expect(new Set(n.tokens.map((x) => x.contract)).size).toBe(n.tokens.length);
    }
    expect(bnb.build().key).toBe("bnb");
    expect(polygon.build().key).toBe("polygon");
    expect(polygon.normalize(` 0x${"AB".repeat(20)} `)).toBe(`0x${"ab".repeat(20)}`);
    expect(bnb.normalize("0x123")).toBeNull();
  });
});

describe("EVM blocks", () => {
  const block = (number: number, miner: string, transactions: object[]) => new FakeClient("n", (_u, b) => (b as Req[]).map((r) => ({ id: r.id, result: { number: hex(number), hash: "b", timestamp: "0x5e9da7ce", miner, transactions } })));
  it("leaves out system addresses, null addresses and calls without coins", async () => {
    const n = block(9, "0xA1", [
      { hash: "1", from: OTHER, to: "0xB2", value: "0x0" },
      { hash: "2", from: ME, to: "0x0000000000000000000000000000000000001000", value: "0x5" },
      { hash: "3", from: NULL, to: NULL, value: "0x0" },
      { hash: "4", from: ME, to: null, value: "0x5" },
      { hash: "5", from: ME, to: "0xC3", value: "0x5" },
    ]);
    const [b] = await make(BNB, [of(n)]).blocks([9]);
    expect(b).toMatchObject({ height: 9, txCount: 5, source: "bnb-rpc", time: new Date(0x5e9da7ce * 1000) });
    expect(b.participants).toEqual([{ address: OTHER, tx: "1" }, { address: ME, tx: "2" }, { address: "0xc3", tx: "5" }, { address: "0xa1", tx: "block reward" }]);
    expect((await make(POLYGON, [of(block(9, NULL, []))]).blocks([9]))[0].participants).toEqual([]);
  });
  it("gives block 0 the time when the network went live, not its earlier stamp", async () => {
    const [b] = await make(BNB, [of(block(0, "0xffffFFFfFFffffffffffffffFfFFFfffFFFfFFfE", []))]).blocks([0]);
    expect(b.time.toISOString()).toBe("2020-08-29T03:24:09.000Z");
    expect(b.participants).toEqual([]);
  });
  it("knows what is reserved", () => {
    expect(isReserved("0x0000000000000000000000000000000000001010")).toBe(true);
    expect(isReserved("0x00000000219ab540356cbb839cbe05303d7705fa")).toBe(false);
  });
});

describe("EVM balances", () => {
  it("reads many at once, above the limit of exact JavaScript numbers", async () => {
    const n = new FakeClient("n", () => [{ id: 0, result: `0x${word(32)}${word(2)}${word(64)}${word(192)}${[3n, 10n ** 27n + 1n].map((v) => word(1) + word(64) + word(32) + word(v)).join("")}` }]);
    const r = await make(POLYGON, [of(n)]).balances([ME, OTHER]);
    expect(r.get(OTHER)).toEqual({ balance: 10n ** 27n + 1n, totalReceived: null, txCount: null });
    expect(n.calls).toHaveLength(1);
  });
});

describe("EVM history", () => {
  it("dates on the grid of each chain, late by less than a day's blocks and never early", async () => {
    for (const c of [BNB, POLYGON]) {
      const n = node([{ h: 2_000_001, nonce: 0, balance: 9n }, { h: 11_111_111, nonce: 1, balance: 5n }, { h: 30_000_007, nonce: 1, balance: 6n }]);
      const h = await make(c, [of(n)]).history(ME, now(6n));
      expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: false, sentCount: 1, toleranceMs: 2 * 86_400_000 });
      for (const [found, real] of [[h.firstActivityAt, 2_000_001], [h.lastOutgoingAt, 11_111_111], [h.lastIncomingAt, 30_000_007]] as const) {
        const late = (found!.getTime() - t(real).getTime()) / 1000;
        expect(late).toBeGreaterThanOrEqual(0);
        expect(late).toBeLessThan(c.day);
      }
    }
  });
  it("tells receiving from spending", async () => {
    const h = await make(BNB, [of(node([{ h: 100, nonce: 0, balance: 5n }, { h: 700_000, nonce: 0, balance: 8n }]))]).history(ME, now(8n), true);
    expect(h).toMatchObject({ neverSpent: true, lastOutgoingAt: null, firstActivityAt: t(100), lastIncomingAt: t(700_000) });
  });
  it("withholds the dates when coins left without a transaction of the account", async () => {
    const events = [{ h: 1_000_000, nonce: 1, balance: 90n }, { h: 25_000_000, nonce: 1, balance: 10n }];
    const h = await make(POLYGON, [of(node(events))]).history(ME, now(10n));
    expect(h).toMatchObject({ complete: false, reconciled: false, neverSpent: false, firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null });
    expect(h.notes[0]).toContain("without a transaction of its own");
  });
  it("does not accept a node that answers with the present state for every block", async () => {
    await expect(make(BNB, [of(node([{ h: 0, nonce: 4, balance: 9n }]))]).history(ME, now(9n))).rejects.toThrow("contradictory");
  });
  it("does not call an account unused when funds arrived during the analysis", async () => {
    expect(await make(BNB, [of(node([]))]).history(ME, now(5n))).toMatchObject({ complete: false, maybeNewer: true, neverSpent: null, firstActivityAt: null });
    // A destroyed contract looks the same as an address never used.
    expect(await make(BNB, [of(node([]))]).history(ME, now(0n))).toMatchObject({ complete: false, maybeNewer: true, neverSpent: null });
  });
  it("does not classify contracts", async () => {
    expect(await make(BNB, [of(node([], { code: "0x6001" }))]).history(ME, now(1n))).toMatchObject({ kind: "CONTRACT", complete: false, neverSpent: null });
  });
});

describe("Archive nodes", () => {
  const events = [{ h: 3_000_000, nonce: 0, balance: 9n }, { h: 9_000_000, nonce: 1, balance: 5n }];
  it("share the work, each within the calls it accepts", async () => {
    const [wide, narrow, plain] = [node(events), node(events), node(events)];
    const a = new EthereumAdapter([of(plain)], [of(wide), of(narrow, { batch: 8 })], 0, 0);
    const list = await Promise.all(Array.from({ length: 30 }, () => a.history(ME, now(5n))));
    for (const h of list) expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: false, sentCount: 1 });
    expect(wide.sizes.length).toBeGreaterThan(3);
    expect(narrow.sizes.length).toBeGreaterThan(3);
    expect(Math.max(...narrow.sizes)).toBeLessThanOrEqual(8);
    expect(Math.max(...wide.sizes)).toBeLessThanOrEqual(50);
    expect(plain.methods.some((m) => /Count|getBalance/.test(m))).toBe(false);
  });
  it("send most of the work to the faster one", async () => {
    const [fast, slow] = [node(events), node(events)];
    const a = new EthereumAdapter([of(node(events))], [of(fast, { paceMs: 250 }), of(slow, { paceMs: 60_000 })], 0, 0);
    await Promise.all(Array.from({ length: 30 }, () => a.history(ME, now(5n))));
    expect(slow.sizes).toHaveLength(1);
    expect(fast.sizes.length).toBeGreaterThan(10);
  });
  it("keep a backup for when the others rest or refuse", async () => {
    const [main, spare] = [node(events), node(events)];
    const a = make(BNB, [of(node(events))], [of(main), of(spare, { tier: 1 })]);
    await a.history(ME, now(5n));
    expect(spare.sizes).toHaveLength(0);
    main.up = false;
    expect((await a.history(ME, now(5n))).complete).toBe(true);
    expect(spare.sizes.length).toBeGreaterThan(0);
  });
  it("put one that refuses past state aside for a while", async () => {
    const pruned = node(events, { refuse: archived });
    const good = node(events);
    const h = await make(POLYGON, [of(good)], [of(pruned), of(good)]).history(ME, now(5n));
    expect(h.complete).toBe(true);
    expect(pruned.sizes).toHaveLength(1);
  });
  it("wait, without blaming the wallet, when none gives past state", async () => {
    const closed = new FakeClient("c", () => { throw new ProviderRejected("gone", 404); });
    const resting = off("r");
    resting.up = false;
    for (const pool of [[of(node(events, { refuse: archived }))], [of(closed)], [of(resting)], [of(resting), of(closed)]]) {
      await expect(make(BNB, [of(node(events))], pool).history(ME, now(5n))).rejects.toBeInstanceOf(ProviderUnavailable);
    }
  });
  it("ask another archive only for the answers that one left out", async () => {
    let n = 0;
    const full = node(events, { refuse: () => (n++ % 2 ? "exceeded its compute units per second capacity" : undefined) });
    const other = node(events);
    const h = await make(BNB, [of(node(events))], [of(full), of(other)]).history(ME, now(5n));
    expect(h).toMatchObject({ complete: true, sentCount: 1 });
  });
});

describe("Block nodes", () => {
  it("split a request for a node that takes few calls", async () => {
    const n = node([]);
    expect((await make(BNB, [of(n, { batch: 2 })]).blocks([1, 2, 3, 4, 5])).map((b) => b.height)).toEqual([1, 2, 3, 4, 5]);
    expect(n.sizes).toEqual([2, 2, 1]);
  });
  it("take turns, and a resting source means waiting", async () => {
    const [a, b] = [node([]), node([])];
    const chain = make(BNB, [of(a), of(b)]);
    for (let i = 0; i < 4; i++) await chain.blocks([i + 1]);
    expect([a.sizes.length, b.sizes.length]).toEqual([2, 2]);
    a.up = b.up = false;
    await expect(chain.blocks([9])).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it("count a real refusal of a block as a failure of the scan", async () => {
    const e = await make(BNB, [of(node([], { refuse: () => "block range not available" }))]).blocks([1]).catch((x) => x);
    expect(e).not.toBeInstanceOf(ProviderUnavailable);
    expect(String(e)).toContain("not available");
  });
});
