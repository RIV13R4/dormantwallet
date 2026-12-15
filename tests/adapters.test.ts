import { describe, expect, it } from "vitest";
import { BitcoinAdapter } from "@/server/adapters/bitcoin";
import { EthereumAdapter } from "@/server/adapters/ethereum";
import { ProviderRejected } from "@/server/providers/client";
import { FakeClient, off } from "./fake";

const ME = "1Me";
const T = 1_400_000_000;
const tx = (id: string, time: number, ins: [string, number][], outs: [string | undefined, number][]) => ({
  txid: id, status: { confirmed: true, block_height: 1, block_time: time },
  vin: ins.map(([a, v]) => ({ prevout: { scriptpubkey_address: a, value: v } })), vout: outs.map(([a, v]) => ({ scriptpubkey_address: a, value: v })),
});

describe("Bitcoin adapter", () => {
  it("collects inputs and outputs once and counts outputs without address", async () => {
    const bci = new FakeClient("bci", () => ({ blocks: [{ hash: "orphan", main_chain: false, tx: [] }, { hash: "h", main_chain: true, time: T, tx: [
      { hash: "a", inputs: [{ prev_out: null }], out: [{ addr: "X", value: 1 }, { value: 0 }] },
      { hash: "b", inputs: [{ prev_out: { addr: "X", value: 1 } }], out: [{ addr: "Y", value: 1 }] }] }] }));
    const [b] = await new BitcoinAdapter(bci, []).blocks([7]);
    expect(b).toMatchObject({ height: 7, hash: "h", txCount: 2, unaddressed: 1, participants: [{ address: "X", tx: "a" }, { address: "Y", tx: "b" }] });
  });
  it("reads blocks from an explorer when the main source is down", async () => {
    const bci = off("bci");
    bci.up = false;
    const ex = new FakeClient("ex", (u) => (u.includes("/blocks/") ? [{ id: "h", height: 7, timestamp: T, tx_count: 1 }] : [tx("a", T, [["P", 2]], [["Q", 1]])]));
    const [b] = await new BitcoinAdapter(bci, [[ex, "http://x"]]).blocks([7]);
    expect(b.participants.map((p) => p.address)).toEqual(["P", "Q"]);
  });
  it("treats change as part of a spend and reconciles with the balance", async () => {
    const ex = new FakeClient("ex", () => [tx("spend", T + 100, [[ME, 100]], [["Z", 60], [ME, 30]]), tx("in", T, [["Z", 100]], [[ME, 100]])]);
    const h = await new BitcoinAdapter(off("bci"), [[ex, "http://x"]]).history(ME, { balance: 30n, totalReceived: 130n, txCount: 2 });
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: false });
    expect(h.movements.map((m) => [m.direction, m.amount])).toEqual([["OUT", -70n], ["IN", 100n]]);
    expect(h.lastIncomingAt).toEqual(new Date(T * 1000));
    expect(h.lastOutgoingAt).toEqual(new Date((T + 100) * 1000));
  });
  it("uses the second history when early miner coins are missing from the explorer", async () => {
    const bci = new FakeClient("bci", () => ({ n_tx: 1, txs: [{ hash: "cb", time: T, block_height: 9, result: 5_000_000_000, inputs: [{ prev_out: null }], out: [] }] }));
    const h = await new BitcoinAdapter(bci, [[new FakeClient("ex", () => []), "http://x"]]).history(ME, { balance: 5_000_000_000n, totalReceived: 5_000_000_000n, txCount: 1 });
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
type Req = { id: number; method: string; params: unknown[] };
const rpc = (fn: (r: Req) => unknown) => ({ client: new FakeClient("rpc", (_u, b) => (b as Req[]).map((r) => ({ id: r.id, result: fn(r) }))), url: "http://rpc" });
const scout = (lists: Record<string, unknown[]>, extra: (u: string) => unknown = () => ({ items: [] })) => ({
  url: "http://s", client: new FakeClient("s", (u) => {
    const action = /action=(\w+)/.exec(u)?.[1];
    if (action) return { message: lists[action]?.length ? "OK" : "No transactions found", result: lists[action] ?? [] };
    return u.endsWith("token-balances") ? lists.tokens ?? [] : extra(u);
  }),
});
const etx = (o: object) => ({ hash: "h", blockNumber: "1", timeStamp: String(T), from: OTHER, to: EME, value: "0", isError: "0", gasUsed: "21000", gasPrice: "1", ...o });

describe("Ethereum adapter", () => {
  it("ignores recipients of calls that move no ETH", async () => {
    const node = rpc(() => ({ number: "0x7", hash: "b", timestamp: "0x1", miner: "0xM", transactions: [{ hash: "1", from: "0xA", to: "0xB", value: "0x0" }, { hash: "2", from: "0xA", to: "0xC", value: "0x5" }], withdrawals: [{ address: "0xW" }] }));
    const [b] = await new EthereumAdapter(node, node, scout({})).blocks([7]);
    expect(b.participants.map((p) => p.address)).toEqual(["0xa", "0xc", "0xm", "0xw"]);
  });
  it("includes fees and internal transfers when reconciling", async () => {
    const s = scout({ txlist: [etx({ hash: "out", from: EME, to: OTHER, value: "400", timeStamp: String(T + 9) }), etx({ hash: "in", value: "30000" })], txlistinternal: [etx({ hash: undefined, transactionHash: "int", value: "500" })] });
    const h = await new EthereumAdapter(rpc(() => "0x"), rpc(() => "0x"), s).history(EME, { balance: 30000n + 500n - 400n - 21000n, totalReceived: null, txCount: 1 });
    expect(h).toMatchObject({ kind: "ACCOUNT", complete: true, reconciled: true, neverSpent: false });
    expect(h.lastOutgoingAt).toEqual(new Date((T + 9) * 1000));
  });
  it("does not count failed or zero-value incoming calls as activity", async () => {
    const s = scout({ txlist: [etx({ hash: "spam", timeStamp: String(T + 999) }), etx({ hash: "failed", value: "7", isError: "1", timeStamp: String(T + 500) }), etx({ hash: "in", value: "10" })] });
    const h = await new EthereumAdapter(rpc(() => "0x"), rpc(() => "0x"), s).history(EME, { balance: 10n, totalReceived: null, txCount: 0 });
    expect(h.lastIncomingAt).toEqual(new Date(T * 1000));
    expect(h).toMatchObject({ reconciled: true, neverSpent: true });
  });
  it("sets contracts apart but not delegated accounts", async () => {
    const a = (code: string) => new EthereumAdapter(rpc(() => code), rpc(() => code), scout({})).history(EME, { balance: 0n, totalReceived: null, txCount: 0 });
    expect((await a("0x6001")).kind).toBe("CONTRACT");
    expect((await a(`0xef0100${"33".repeat(20)}`)).kind).toBe("ACCOUNT");
  });
  it("finds staking income that is not a transaction", async () => {
    const s = scout({ txlist: [etx({ value: "10" })] }, (u) => ({ items: u.endsWith("withdrawals") ? [{ timestamp: "2026-12-01T00:00:00Z" }] : [] }));
    const h = await new EthereumAdapter(rpc(() => "0x"), rpc(() => "0x"), s).history(EME, { balance: 999n, totalReceived: null, txCount: 0 });
    expect(h.lastIncomingAt).toEqual(new Date("2026-12-01T00:00:00Z"));
  });
  it("dates the last spend from archive state", async () => {
    const SPENT_AT = 123_457;
    const node = rpc((r) => (r.method === "eth_getCode" ? "0x" : r.method === "eth_blockNumber" ? "0xf4240" : { timestamp: r.params[0] }));
    const archive = rpc((r) => (Number(r.params[1]) >= SPENT_AT ? "0x5" : "0x4"));
    const h = await new EthereumAdapter(node, archive, scout({ txlist: [etx({ value: "10" })] })).history(EME, { balance: 10n, totalReceived: null, txCount: 5 });
    expect(h.lastOutgoingAt).toEqual(new Date(SPENT_AT * 1000));
  });
  it("keeps only listed tokens with a real market", async () => {
    const t = (o: object) => ({ value: "5", token: { address_hash: "0xT", symbol: "T", name: "T", decimals: "6", type: "ERC-20", exchange_rate: "1", circulating_market_cap: "9000000", reputation: "ok", ...o } });
    const h = await new EthereumAdapter(rpc(() => "0x"), rpc(() => "0x"), scout({ tokens: [t({}), t({ circulating_market_cap: null }), t({ type: "ERC-721" }), t({ reputation: "scam" })] })).history(EME, { balance: 0n, totalReceived: null, txCount: 0 });
    expect(h.tokens).toHaveLength(1);
  });
});
