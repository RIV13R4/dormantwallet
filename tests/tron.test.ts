import { describe, expect, it } from "vitest";
import { TronAdapter, sun } from "@/server/adapters/tron";
import { normalizeTron, tronBytes } from "@/server/domain/address-tron";
import { tron } from "@/networks/tron";
import { ProviderUnavailable } from "@/server/providers/client";
import { FakeClient, off } from "./fake";

// Synthetic addresses: the same byte repeated.
const hex = (n: string) => `41${n.repeat(20)}`;
const ME = normalizeTron(hex("11"))!;
const OTHER = normalizeTron(hex("22"))!;
const T = 1_600_000_000_000;
const DAY = 86_400_000;

type Any = Record<string, unknown>;
const raw = (txID: string, type: string, value: Any, ret: Any = { contractRet: "SUCCESS" }) => ({ txID, ret: [ret], raw_data: { contract: [{ type, parameter: { value } }] } });
let n = 0;
const tx = (time: number, type: string, value: Any, ret?: Any) => ({ ...raw(`tx${n++}`, type, value, { contractRet: "SUCCESS", fee: 0, ...ret }), block_timestamp: time, blockNumber: 1 });
const pay = (time: number, from: string, to: string, amount: number, ret?: Any) => tx(time, "TransferContract", { owner_address: from, to_address: to, amount }, ret);
const dust = (time: number) => tx(time, "TransferAssetContract", { owner_address: hex("22"), to_address: hex("11"), asset_name: "1", amount: 5 });
const inner = (tx_id: string, time: number, amount: number, rejected = false) => ({ tx_id, block_timestamp: time, data: { rejected, call_value: { _: amount } } });

type Page = { items: unknown[]; more?: boolean };
/** Answers like the real services. `lists` receives the kind of list and the query of each request. */
function adapter(account: Any, lists: (kind: "all" | "from" | "to" | "inner", q: URLSearchParams) => Page) {
  const word = (v: bigint) => v.toString(16).padStart(64, "0");
  const node = new FakeClient("node", (u, body) => {
    if (u.endsWith("/wallet/getaccount")) return account;
    if (!u.endsWith("/wallet/triggerconstantcontract")) throw new Error(`unexpected ${u}`);
    const words = (body as { data: string }).data.slice(124).match(/.{64}/g)!;
    return { constant_result: [words.map((_, i) => word(i % 2 ? (i === 3 ? 0n : 1n) : BigInt(i + 7))).join("")] };
  });
  const index = new FakeClient("grid", (u) => {
    const { pathname, searchParams: q } = new URL(u);
    const r = lists(pathname.endsWith("/internal-transactions") ? "inner" : q.get("only_from") ? "from" : q.get("only_to") ? "to" : "all", q);
    return { success: true, data: r.items, meta: r.more ? { fingerprint: "more" } : {} };
  });
  return { index, node, a: new TronAdapter([[node, "http://n"]], [index, "http://g"], 0) };
}
const born = (over: Any = {}) => ({ address: ME, create_time: T - 3000, ...over });
const holds = (balance: bigint) => ({ balance, totalReceived: null, txCount: null });

describe("TRON addresses", () => {
  it("has one form for both spellings and checks the sum", () => {
    expect(ME).toMatch(/^T[1-9A-HJ-NP-Za-km-z]{33}$/);
    expect(normalizeTron(ME)).toBe(ME);
    expect(tronBytes(ME)).toBe("11".repeat(20));
    expect(normalizeTron(ME.slice(0, -1) + (ME.endsWith("1") ? "2" : "1"))).toBeNull();
    for (const bad of ["", "T", `0x${"11".repeat(20)}`, "00".repeat(21)]) expect(normalizeTron(bad)).toBeNull();
  });
  it("lists tokens and labels in their canonical form", () => {
    for (const a of [...tron.tokens.map((t) => t.contract), ...Object.keys(tron.labels)]) expect(normalizeTron(a)).toBe(a);
    expect(normalizeTron(hex("00"))).toBe(Object.keys(tron.labels)[0]);
  });
});

describe("TRON blocks and balances", () => {
  const read = (block: unknown, height: number) => new TronAdapter([], [new FakeClient("grid", () => block), "http://g"]).blocks([height]);
  it("takes whoever signs and whoever receives TRX, in either spelling", async () => {
    const [b] = await read({ blockID: "h", block_header: { raw_data: { number: 9, timestamp: T } }, transactions: [
      raw("a", "TransferContract", { owner_address: hex("11"), to_address: OTHER, amount: 5 }),
      raw("b", "TransferContract", { owner_address: ME, to_address: hex("33"), amount: 5 }, { contractRet: "FAILED" }),
      raw("c", "TransferAssetContract", { owner_address: ME, to_address: hex("44"), amount: 5 }),
      raw("d", "TriggerSmartContract", { owner_address: hex("55"), contract_address: hex("66"), call_value: 5 }),
      raw("e", "DelegateResourceContract", { owner_address: ME, receiver_address: hex("77"), balance: 5 })] }, 9);
    expect(b).toMatchObject({ height: 9, hash: "h", time: new Date(T), txCount: 5, participants: [{ address: ME, tx: "a" }, { address: OTHER, tx: "a" }, { address: normalizeTron(hex("55")), tx: "d" }] });
  });
  it("reads the first blocks, which lack a time, a number or transactions", async () => {
    const [b] = await read({ blockID: "g", block_header: { raw_data: {} }, transactions: [raw("a", "TransferContract", { owner_address: "7YxAaK71utTpYJ8u4Zna7muWxd1pQwimpGxy8", to_address: ME, amount: 1 }), raw("b", "TransferContract", { to_address: OTHER, amount: -9 })] }, 0);
    expect(b).toMatchObject({ height: 0, time: new Date("2018-06-25T01:51:09Z"), participants: [{ address: ME }] });
    expect((await read({ blockID: "x", block_header: { raw_data: { number: 1, timestamp: T } } }, 1))[0].participants).toEqual([]);
  });
  it("fails on a block the source does not have, and waits when the source rests", async () => {
    await expect(read({}, 5)).rejects.not.toBeInstanceOf(ProviderUnavailable);
    await expect(read({ Error: "request credit rate exceeded, suspended for 5 s" }, 5)).rejects.toBeInstanceOf(ProviderUnavailable);
  });
  const bal = (values: bigint[]) => new FakeClient("n", () => ({ constant_result: [values.map((v) => v.toString(16).padStart(64, "0")).join("")] }));
  it("reads balances exactly, without the addresses that cannot have one", async () => {
    const r = await new TronAdapter([[bal([99_000_000_000_000_001n, (1n << 64n) - 5n]), "http://n"]], [off("g"), ""]).balances([ME, "nonsense", OTHER]);
    expect([...r]).toEqual([[ME, holds(99_000_000_000_000_001n)]]);
  });
  it("turns to the second node, and waits when one that could answer is resting", async () => {
    const down = off("a");
    down.up = false;
    expect((await new TronAdapter([[down, "http://a"], [bal([4n]), "http://b"]], [off("g"), ""]).balances([ME])).get(ME)?.balance).toBe(4n);
    const broken = new FakeClient("b", () => ({ constant_result: [""] }));
    await expect(new TronAdapter([[down, "http://a"], [broken, "http://b"]], [off("g"), ""]).balances([ME])).rejects.toBeInstanceOf(ProviderUnavailable);
    await expect(new TronAdapter([[broken, "http://b"]], [off("g"), ""]).balances([ME])).rejects.not.toBeInstanceOf(ProviderUnavailable);
  });
  it("recovers amounts that JSON numbers cannot hold", () => {
    const b = 99_000_000_000_000_001n;
    let v = "";
    for (let x = b; ; x >>= 7n) { const last = x < 128n; v += (Number(x & 127n) | (last ? 0 : 128)).toString(16).padStart(2, "0"); if (last) break; }
    expect(sun(Number(b), `1215${hex("11")}18${v}70ff`)).toBe(b);
    expect(sun(Number(b))).toBeNull();
    expect(sun(12)).toBe(12n);
  });
});

describe("TRON histories", () => {
  it("separates receiving from spending and adds up to the balance", async () => {
    const call = tx(T + 3 * DAY, "TriggerSmartContract", { owner_address: hex("11"), contract_address: hex("66"), call_value: 100 }, { fee: 3 });
    const all = [dust(T + 9 * DAY), pay(T + 8 * DAY, OTHER, ME, 1), call,
      tx(T + 2 * DAY, "FreezeBalanceV2Contract", { owner_address: ME, frozen_balance: 200 }), pay(T + DAY, hex("11"), hex("22"), 50, { contractRet: "REVERT", fee: 2 }), pay(T, OTHER, ME, 1000)];
    const { a, index } = adapter(born({ latest_opration_time: T + 3 * DAY - 3000, frozenV2: [{ amount: 200 }, { type: "ENERGY" }] }),
      (k) => ({ items: k === "all" ? all : [inner(call.txID, T + 3 * DAY, 30), inner("bad", T + 4 * DAY, 999, true), inner("win", T + 5 * DAY, 40)] }));
    const h = await a.history(ME, holds(1000n - 2n - 200n - 103n + 30n + 40n + 1n));
    expect(h).toMatchObject({
      kind: "ACCOUNT", complete: true, reconciled: true, neverSpent: false, sentCount: 3,
      firstActivityAt: new Date(T), lastOutgoingAt: new Date(T + 3 * DAY), lastIncomingAt: new Date(T + 8 * DAY),
    });
    expect(h.movements.map((m) => [m.direction, m.amount])).toEqual([["IN", 1n], ["IN", 40n], ["OUT", -73n], ["OUT", -200n], ["OUT", -2n], ["IN", 1000n]]);
    expect(h.notes).toEqual([expect.stringContaining("0.0002 TRX are staked")]);
    expect(index.calls).toHaveLength(2);
  });
  it("counts TRX sent by a contract as the last receipt", async () => {
    const { a } = adapter(born(), (k) => ({ items: k === "all" ? [pay(T, OTHER, ME, 5)] : [inner("win", T + DAY, 7)] }));
    expect(await a.history(ME, holds(12n))).toMatchObject({ neverSpent: true, lastOutgoingAt: null, lastIncomingAt: new Date(T + DAY), complete: true, reconciled: true, sentCount: 0 });
  });
  it("counts a vote as the owner acting and never a token received", async () => {
    const vote = tx(T + DAY, "VoteWitnessContract", { owner_address: ME });
    const { a } = adapter(born({ latest_opration_time: T + DAY }), (k) => ({ items: k === "all" ? [dust(T + 5 * DAY), vote, pay(T, OTHER, ME, 5)] : [] }));
    expect(await a.history(ME, holds(5n))).toMatchObject({ neverSpent: false, lastOutgoingAt: new Date(T + DAY), lastIncomingAt: new Date(T), reconciled: true });
  });
  it("looks further back when tokens hide the last spend and the last receipt", async () => {
    const spend = pay(T + DAY, ME, OTHER, 1);
    const { a, index } = adapter(born({ latest_opration_time: T + DAY }), (k, q) => {
      if (k === "all") return { items: [dust(T + 20 * DAY), dust(T + 19 * DAY)], more: true };
      if (k === "from") return { items: [spend], more: true };
      if (k === "inner") return { items: [] };
      expect([q.get("max_timestamp"), q.get("min_timestamp")]).toEqual([String(T + 19 * DAY), String(T + DAY)]);
      return q.get("fingerprint") ? { items: [pay(T + 2 * DAY, OTHER, ME, 9)] } : { items: [dust(T + 18 * DAY)], more: true };
    });
    const h = await a.history(ME, holds(5n));
    expect(h).toMatchObject({ complete: true, reconciled: false, firstActivityAt: new Date(T), lastOutgoingAt: new Date(T + DAY), lastIncomingAt: new Date(T + 2 * DAY) });
    expect(h.sentCount).toBeUndefined();
    expect(index.calls).toHaveLength(5);
  });
  it("says so when the last receipt was not reached", async () => {
    const { a } = adapter(born(), (k) => (k === "from" || k === "inner" ? { items: [] } : { items: [dust(T + 20 * DAY)], more: true }));
    const h = await a.history(ME, holds(5n));
    expect(h).toMatchObject({ complete: false, maybeNewer: true, reconciled: false, lastIncomingAt: null, lastOutgoingAt: null, neverSpent: true });
    expect(h.notes[0]).toContain("may be recent");
  });
  it("uses the account record when the index misses an action of the owner", async () => {
    const { a } = adapter(born({ latest_opration_time: T + 50 * DAY }), (k) => ({ items: k === "all" ? [pay(T, OTHER, ME, 5)] : [] }));
    const h = await a.history(ME, holds(5n));
    expect(h).toMatchObject({ complete: false, reconciled: false, neverSpent: false, lastOutgoingAt: new Date(T + 50 * DAY + 3000) });
    expect(h.sentCount).toBeUndefined();
  });
  it("does not classify contracts and claims nothing about addresses without an account, which may be destroyed contracts", async () => {
    expect(await adapter({ address: ME, type: "Contract" }, () => ({ items: [] })).a.history(ME, holds(5n))).toMatchObject({ kind: "CONTRACT", neverSpent: null });
    const { a, index } = adapter({}, () => ({ items: [] }));
    expect(await a.history(ME, holds(0n))).toMatchObject({ kind: "ACCOUNT", neverSpent: null, complete: false, maybeNewer: true, firstActivityAt: null });
    expect(await a.history(ME, holds(5n))).toMatchObject({ neverSpent: null, complete: false, maybeNewer: true });
    expect(index.calls).toHaveLength(0);
  });
  it("leaves out a token that did not answer and shares the request between wallets", async () => {
    const { a, node } = adapter(born(), () => ({ items: [] }));
    const [x, y] = await Promise.all([a.history(ME, holds(0n)), a.history(OTHER, holds(0n))]);
    expect(node.calls.filter((c) => c.includes("constant"))).toHaveLength(1);
    expect(x.tokens).toHaveLength(tron.tokens.length - 1);
    expect(x.tokens![0]).toEqual({ contract: tron.tokens[0].contract, amount: 7n });
    expect(y.tokens).toHaveLength(tron.tokens.length);
  });
  it("waits when the index rests", async () => {
    const { a } = adapter(born(), () => { throw new ProviderUnavailable("resting"); });
    await expect(a.history(ME, holds(5n))).rejects.toBeInstanceOf(ProviderUnavailable);
  });
});
