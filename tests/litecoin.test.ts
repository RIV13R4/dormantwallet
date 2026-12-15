import { describe, expect, it } from "vitest";
import { LitecoinAdapter } from "@/server/adapters/litecoin";
import { normalizeLitecoin } from "@/server/domain/address-utxo";
import { ProviderRejected, ProviderUnavailable } from "@/server/providers/client";
import { createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { FakeClient } from "./fake";

// Synthetic addresses: the hash is one repeated byte.
const addr = (version: number, fill: number) => createBase58check(sha256).encode(Uint8Array.from([version, ...Array(20).fill(fill)]));
const ME = addr(0x30, 1), YOU = addr(0x30, 2), SCRIPT = addr(0x32, 3);
const T = 1_400_000_000;
const tx = (id: string, time: number, ins: [string, number][], outs: [string | undefined, number][]) => ({
  txid: id, status: { confirmed: true, block_height: 1, block_time: time },
  vin: ins.map(([a, v]) => ({ prevout: { scriptpubkey_address: a, value: v } })), vout: outs.map(([a, v]) => ({ scriptpubkey_address: a, value: v })),
});
const now = (balance: bigint, totalReceived: bigint | null, txCount: number) => ({ balance, totalReceived, txCount });

describe("Litecoin addresses", () => {
  it("gives both spellings of a script address one form", () => {
    expect(normalizeLitecoin(addr(0x05, 3))).toBe(SCRIPT);
    expect(normalizeLitecoin(` ${SCRIPT} `)).toBe(SCRIPT);
    expect(SCRIPT[0]).toBe("M");
    expect(normalizeLitecoin(ME)).toBe(ME);
  });
  it("accepts public segwit and refuses other networks, typing errors and MWEB outputs", () => {
    // Read from block 3,000,000.
    const live = "ltc1q435e3h004fc3nesdfwnh6wyduhjwxl2fmnaqtl";
    expect(normalizeLitecoin(live.toUpperCase())).toBe(live);
    for (const bad of [`${live.slice(0, -1)}q`, addr(0, 1), `${ME.slice(0, -1)}1`, "ltc1gfnhvzne2c8sjksm5rytljxq2qnkr0txa02389ecefeakvgf94u8qrmeeps", ""]) expect(normalizeLitecoin(bad)).toBeNull();
  });
});

describe("Litecoin adapter", () => {
  it("reads every page of a block and leaves MWEB and bare public keys without address", async () => {
    const all = Array.from({ length: 26 }, (_, i) => tx(`t${i}`, T, i ? [[ME, 5]] : [], [[YOU, 1]]));
    all[25].vout.push({ scriptpubkey_address: undefined, value: 1 }, { scriptpubkey_address: "ltc1gfnhvzne2c8sjksm5rytljxq2qnkr0txa02389ecefeakvgf94u8qrmeeps", value: 9 });
    const c = new FakeClient("x", (u) => (u.includes("/blocks/") ? [{ id: "h", height: 7, timestamp: T, tx_count: 26 }] : all.slice(Number(u.split("/txs/")[1]), Number(u.split("/txs/")[1]) + 25)));
    const [b] = await new LitecoinAdapter(c).blocks([7]);
    expect(b).toMatchObject({ height: 7, hash: "h", time: new Date(T * 1000), txCount: 26, unaddressed: 2, participants: [{ address: YOU, tx: "t0" }, { address: ME, tx: "t1" }] });
  });
  it("does not accept half a block", async () => {
    const c = new FakeClient("x", (u) => (u.includes("/blocks/") ? [{ id: "h", height: 7, timestamp: T, tx_count: 3 }] : [tx("a", T, [], [[ME, 1]])]));
    await expect(new LitecoinAdapter(c).blocks([7])).rejects.toThrow("1 of 3");
  });
  it("subtracts exactly, leaves refused addresses out and never trusts a rounded total", async () => {
    const c = new FakeClient("x", (u) => {
      if (u.endsWith("/bad")) throw new ProviderRejected("no", 400);
      if (u.endsWith("/big/utxo")) return [{ value: 7, status: { confirmed: true } }, { value: 100, status: { confirmed: false } }];
      return { chain_stats: u.endsWith("/big") ? { funded_txo_sum: 9_007_199_254_740_994, spent_txo_sum: 9_007_199_254_740_992, tx_count: 4 } : { funded_txo_sum: 130, spent_txo_sum: 100, tx_count: 2 } };
    });
    const r = await new LitecoinAdapter(c).balances(["a", "bad", "big"]);
    expect([...r]).toEqual([["a", now(30n, 130n, 2)], ["big", now(7n, null, 4)]]);
  });
  it("passes on a refusal that is not about the address, and a resting source", async () => {
    await expect(new LitecoinAdapter(new FakeClient("x", () => { throw new ProviderRejected("blocked", 403); })).balances(["a"])).rejects.toThrow("blocked");
    const resting = new LitecoinAdapter(new FakeClient("x", () => { throw new ProviderUnavailable("resting"); }));
    for (const call of [resting.blocks([1]), resting.balances(["a"]), resting.history("a", now(1n, 1n, 1)), resting.tip()]) await expect(call).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  it("treats change as part of a spend and reconciles with the balance", async () => {
    const c = new FakeClient("x", () => [tx("spend", T + 100, [[ME, 100]], [[YOU, 60], [ME, 30]]), tx("in", T, [[YOU, 100]], [[ME, 100]])]);
    const h = await new LitecoinAdapter(c).history(ME, now(30n, 130n, 2));
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: false, notes: [], firstActivityAt: new Date(T * 1000), lastIncomingAt: new Date(T * 1000), lastOutgoingAt: new Date((T + 100) * 1000) });
    expect(h.movements.map((m) => [m.direction, m.amount])).toEqual([["OUT", -70n], ["IN", 100n]]);
  });
  it("proves that an address never spent", async () => {
    const h = await new LitecoinAdapter(new FakeClient("x", () => [tx("in", T, [[YOU, 5]], [[ME, 5]])])).history(ME, now(5n, 5n, 1));
    expect(h).toMatchObject({ complete: true, reconciled: true, neverSpent: true, lastOutgoingAt: null });
  });
  it("leaves unknown dates empty when there is more history than it reads", async () => {
    let n = 0;
    const c = new FakeClient("x", () => Array.from({ length: 25 }, () => tx(`t${n}`, T - n++, [[YOU, 1]], [[ME, 1]])));
    const h = await new LitecoinAdapter(c).history(ME, now(5n, 900n, 999));
    expect(c.calls).toHaveLength(6);
    expect(h).toMatchObject({ complete: false, reconciled: false, neverSpent: false, firstActivityAt: null, lastOutgoingAt: null, lastIncomingAt: new Date(T * 1000) });
    expect(h.notes).toHaveLength(2);
    expect((await new LitecoinAdapter(c).history(ME, now(5n, null, 999))).neverSpent).toBeNull();
  });
  it("reads a history of a few pages to its first use", async () => {
    const all = Array.from({ length: 60 }, (_, i) => tx(`t${i}`, T - i, i === 1 ? [[ME, 1]] : [], i === 1 ? [] : [[ME, 1]]));
    const c = new FakeClient("x", (u) => { const i = all.findIndex((t) => u.endsWith(`/${t.txid}`)) + 1; return all.slice(i, i + 25); });
    const h = await new LitecoinAdapter(c).history(ME, now(58n, 59n, 60));
    expect(c.calls).toHaveLength(3);
    expect(h).toMatchObject({ complete: true, reconciled: true, firstActivityAt: new Date((T - 59) * 1000), lastOutgoingAt: new Date((T - 1) * 1000) });
  });
  it("says so when the history does not add up", async () => {
    const h = await new LitecoinAdapter(new FakeClient("x", () => [tx("in", T, [[YOU, 5]], [[ME, 5]])])).history(ME, now(3n, 5n, 1));
    expect(h).toMatchObject({ reconciled: false, neverSpent: false, lastOutgoingAt: null });
    expect(h.notes[0]).toContain("do not add up");
  });
  it("does not call a short or empty list complete when the explorer counts more", async () => {
    const short = new LitecoinAdapter(new FakeClient("x", () => [tx("in", T, [[YOU, 5]], [[ME, 5]])]));
    expect(await short.history(ME, now(5n, 5n, 2))).toMatchObject({ complete: false, reconciled: false, firstActivityAt: null });
    await expect(new LitecoinAdapter(new FakeClient("x", () => [])).history(ME, now(5n, 5n, 2))).rejects.toThrow("no transactions");
  });
});
