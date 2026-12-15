import { describe, expect, it } from "vitest";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { DogecoinAdapter } from "@/server/adapters/dogecoin";
import { normalizeDogecoin } from "@/server/domain/address-utxo";
import { ProviderRejected, ProviderUnavailable } from "@/server/providers/client";
import { FakeClient, off } from "./fake";

// Synthetic addresses: the hash is one repeated byte.
const addr = (version: number, fill: number) => createBase58check(sha256).encode(Uint8Array.from([version, ...Array(20).fill(fill)]));
const ME = addr(0x1e, 1), YOU = addr(0x1e, 2);
const T = 1_400_000_000;
const at = (s: number) => new Date(s * 1000);
type Row = { hash: string; block: number | null; time: number; balance_change: string; value_sent: string; value_received: string; p2pk?: true };
const coins = (n: number) => `${n}.00000000`;
const row = (hash: string, time: number, received: number, sent = 0): Row => ({ hash, time, block: 5, balance_change: coins(received - sent), value_sent: coins(sent), value_received: coins(received) });
/** Rows newest first, served 10 per page like the explorer does. */
const explorer = (rows: Row[], summary: object = {}) => new FakeClient("doge", (u) => {
  const p = Number(u.split("page=")[1]);
  return { status: "success", data: { summary: { confirmed_balance: "0.00000000", confirmed_received: "0.00000000", txs_total: rows.length, txs_sent: rows.filter((r) => Number(r.value_sent)).length, ...summary }, transactions: rows.slice(10 * p - 10, 10 * p) } };
});
const read = (c: FakeClient, balance: bigint) => new DogecoinAdapter(c, []).history(ME, { balance: balance * 100_000_000n, totalReceived: null, txCount: null });
const out = (...addresses: string[]) => ({ value: 1.1, scriptPubKey: addresses.length ? { addresses } : {} });
const node = (key = "n") => new FakeClient(key, (_u, b) => {
  const { method, params } = b as { method: string; params: unknown[] };
  if (method === "getblockcount") return { result: 99 };
  if (method === "getblockhash") return params[0] === 7 ? { result: "h" } : { result: null, error: { code: -8, message: "Block height out of range" } };
  return { result: { hash: "h", height: 7, time: T, tx: [{ txid: "a", vin: [{ coinbase: "00" }], vout: [out(ME)] }, { txid: "b", vin: [{ txid: "a", vout: 0 }], vout: [out(YOU), out(ME), out(), out(ME, YOU)] }] } };
});

describe("Dogecoin addresses", () => {
  it("accepts key and script addresses of this network only", () => {
    const script = addr(0x16, 1);
    expect(normalizeDogecoin(` ${ME} `)).toBe(ME);
    expect(normalizeDogecoin(script)).toBe(script);
    for (const bad of [addr(0x30, 1), addr(0, 1), `${ME.slice(0, -1)}1`, ""]) expect(normalizeDogecoin(bad)).toBeNull();
  });
});

describe("Dogecoin adapter", () => {
  it("registers who receives in a block; scripts of nobody or of several stay unaddressed", async () => {
    const [b] = await new DogecoinAdapter(off("x"), [[node(), "http://n"]]).blocks([7]);
    expect(b).toMatchObject({ height: 7, hash: "h", time: at(T), txCount: 2, unaddressed: 2, participants: [{ address: ME, tx: "a" }, { address: YOU, tx: "b" }] });
  });
  it("uses the second node while the first rests, and waits when both rest", async () => {
    const [a, b] = [node("a"), node("b")];
    a.up = false;
    const x = new DogecoinAdapter(off("x"), [[a, "http://a"], [b, "http://b"]]);
    expect(await x.tip()).toBe(99);
    expect(a.calls).toHaveLength(0);
    b.up = false;
    await expect(x.blocks([7])).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it("tells a used allowance from a question without answer", async () => {
    const busy = new FakeClient("a", () => ({ error: { message: "rate limit exceeded" } }));
    await expect(new DogecoinAdapter(off("x"), [[busy, "http://a"]]).tip()).rejects.toBeInstanceOf(ProviderUnavailable);
    const e = await new DogecoinAdapter(off("x"), [[node(), "http://n"]]).blocks([8]).catch((x) => x);
    expect(e).not.toBeInstanceOf(ProviderUnavailable);
    expect(String(e)).toContain("out of range");
  });
  it("keeps amounts above 2^53 exact and leaves refused addresses out", async () => {
    const c = new FakeClient("x", (u) => {
      if (u.includes("bad")) throw new ProviderRejected("no", 400);
      return { data: { summary: { confirmed_balance: "90071992.54740993", confirmed_received: "55812863335.15200844", txs_total: 3, txs_sent: 1 }, transactions: [] } };
    });
    expect([...(await new DogecoinAdapter(c, []).balances([ME, "bad"]))]).toEqual([[ME, { balance: 9_007_199_254_740_993n, totalReceived: 5_581_286_333_515_200_844n, txCount: 3 }]]);
    const blocked = new FakeClient("x", () => { throw new ProviderRejected("blocked", 403); });
    await expect(new DogecoinAdapter(blocked, []).balances([ME])).rejects.toThrow("blocked");
  });
  it("waits when the explorer rests", async () => {
    const c = new FakeClient("x", () => { throw new ProviderUnavailable("resting"); });
    await expect(new DogecoinAdapter(c, []).balances([ME])).rejects.toBeInstanceOf(ProviderUnavailable);
    await expect(read(c, 1n)).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it("treats change as part of a spend and reconciles with the balance", async () => {
    const h = await read(explorer([row("spend", T + 100, 30, 100), row("in", T, 100)]), 30n);
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: false, notes: [], firstActivityAt: at(T), lastIncomingAt: at(T), lastOutgoingAt: at(T + 100) });
    expect(h.movements.map((m) => [m.direction, m.amount])).toEqual([["OUT", -7_000_000_000n], ["IN", 10_000_000_000n]]);
  });
  it("adds both parts of a transaction paid to the address and to its public key", async () => {
    const h = await read(explorer([row("a", T, 2), { ...row("a", T, 3), p2pk: true }]), 5n);
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: true, lastOutgoingAt: null });
    expect(h.movements).toHaveLength(1);
  });
  it("reads a long history from both ends", async () => {
    const rows = Array.from({ length: 205 }, (_, i) => (i === 12 ? row("out", T - i, 0, 1) : row(`t${i}`, T - i, 1)));
    const c = explorer(rows);
    const h = await read(c, 203n);
    expect(c.calls.map((u) => u.split("page=")[1])).toEqual(["1", "2", "21"]);
    expect(h).toMatchObject({ complete: true, reconciled: false, neverSpent: false, firstActivityAt: at(T - 204), lastIncomingAt: at(T), lastOutgoingAt: at(T - 12) });
    expect(h.notes[0]).toContain("25 of 205");
  });
  it("does not take an old spend for the last one", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => (i === 195 || i === 150 ? row(`o${i}`, T - i, 0, 1) : row(`t${i}`, T - i, 1)));
    const h = await read(explorer(rows), 0n);
    expect(h).toMatchObject({ complete: false, neverSpent: false, lastOutgoingAt: null, firstActivityAt: at(T - 199), lastIncomingAt: at(T) });
    expect(h.notes.join(" ")).toContain("last spend is not among the latest 120");
  });
  it("counts the last page when it completes the history", async () => {
    const rows = Array.from({ length: 130 }, (_, i) => (i === 125 ? row("out", T - i, 0, 1) : row(`t${i}`, T - i, 1)));
    expect(await read(explorer(rows), 128n)).toMatchObject({ complete: true, reconciled: true, lastOutgoingAt: at(T - 125) });
  });
  it("gives no dates when a funded address comes without transactions", async () => {
    await expect(read(explorer([]), 5n)).rejects.toThrow("no transactions");
  });
  it("does not trust pages that shifted while they were read", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`t${i}`, T - i, 1));
    let n = 0;
    const base = explorer(rows);
    const c = new FakeClient("x", async (u) => { const r = await base.get<{ data: { summary: { txs_total: number } } }>(u); r.data.summary.txs_total += n++; return r; });
    const h = await read(c, 30n);
    expect(h).toMatchObject({ complete: false, reconciled: false, firstActivityAt: null, lastIncomingAt: at(T) });
    expect(h.notes[0]).toContain("new transaction arrived");
  });
});
