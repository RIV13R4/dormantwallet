import { describe, expect, it } from "vitest";
import { csv } from "@/lib/csv";
import { readEvm } from "@/server/tracer/evm";
import { draw, NEW_COINS, nextSteps, origins, pairs, type Price } from "@/server/tracer/graph";
import { readTags } from "@/server/tracer/known";
import { observe } from "@/server/tracer/observe";
import { readSolana } from "@/server/tracer/solana";
import { readTron } from "@/server/tracer/tron";
import type { Known, Reading, Transfer } from "@/server/tracer/types";
import { coinJoinShape, readUtxo, utxoTransfers } from "@/server/tracer/utxo";

const DAY = 86_400_000;
const price: Price = (asset, amount) => (asset === "unpriced" ? null : Number(amount));
let id = 0;
const pay = (from: string | null, to: string, amount: number, at = 0, more: Partial<Transfer> = {}): Transfer => ({ tx: `t${id++}`, n: 0, at, from, to, asset: "", amount: String(amount), kind: "NATIVE", ...more });
const read = (transfers: Transfer[], more: Partial<Reading> = {}): Reading => ({ transfers, together: [], txsRead: transfers.length, txsTotal: transfers.length, complete: true, fromStart: true, busy: false, notes: [], ...more });
const none = new Map<string, Known>();

const utxo = (ins: [string, number][], outs: [string, number][], coinbase = false) => ({
  txid: `x${id++}`, status: { confirmed: true, block_height: 1, block_time: 1000 },
  vin: coinbase ? [{ is_coinbase: true, prevout: null }] : ins.map(([a, value]) => ({ prevout: { scriptpubkey_address: a, value } })),
  vout: outs.map(([a, value]) => ({ scriptpubkey_address: a, value })),
});

describe("Bitcoin and Litecoin transfers", () => {
  it("divides outputs among the senders and leaves change out, the same from both sides", () => {
    const t = utxo([["A", 75], ["B", 25]], [["C", 60], ["A", 36]]);
    const fromA = utxoTransfers(t, "A"), fromC = utxoTransfers(t, "C");
    expect(fromA.list.map((x) => [x.from, x.to, x.amount, x.shared])).toEqual([["A", "C", "45", true]]);
    expect(fromA.together).toEqual(["B"]);
    expect(fromC.list.map((x) => [x.from, x.to, x.amount])).toEqual([["A", "C", "45"], ["B", "C", "15"]]);
    // Read from both sides, it is still one transfer.
    expect(pairs([...fromA.list, ...fromC.list], price).find((e) => e.from === "A")).toMatchObject({ count: 1, eur: 45 });
  });
  it("marks new coins and transactions shaped like a CoinJoin", () => {
    expect(utxoTransfers(utxo([], [["M", 50]], true), "M").list).toMatchObject([{ from: null, to: "M", amount: "50" }]);
    const join = utxo([1, 2, 3, 4, 5].map((i): [string, number] => [`i${i}`, 11]), [1, 2, 3, 4, 5].map((i): [string, number] => [`o${i}`, 10]));
    expect(coinJoinShape(join)).toBe(true);
    const r = utxoTransfers(join, "i1");
    expect(r.list.every((x) => x.mixed)).toBe(true);
    expect(r.together).toEqual([]);
    expect(coinJoinShape(utxo([["A", 60]], [1, 2, 3, 4, 5].map((i): [string, number] => [`o${i}`, 10])))).toBe(false);
  });
  it("reads every page of a quiet address, and only the latest of a busy one", async () => {
    const serve = (total: number) => { const calls: string[] = []; return { calls, get: async <T>(path: string) => { calls.push(path); return (/txs/.test(path) ? Array.from({ length: Math.min(25, total - 25 * calls.filter((c) => /txs/.test(c)).length + 25) }, () => utxo([["A", 10]], [["B", 9]])) : { chain_stats: { tx_count: total } }) as T; } }; };
    const quiet = serve(30), a = await readUtxo(quiet.get, "A");
    expect(a).toMatchObject({ txsRead: 30, complete: true, busy: false, fromStart: true });
    expect(quiet.calls[2]).toMatch(/\/txs\/chain\/x\d+$/);
    expect(await readUtxo(serve(5000).get, "A")).toMatchObject({ txsRead: 50, complete: false, busy: true, fromStart: false });
    expect(await readUtxo(serve(0).get, "A")).toMatchObject({ txsRead: 0, complete: true });
  });
});

const A = `0x${"a".repeat(40)}`, B = `0x${"b".repeat(40)}`, T = `0x${"c".repeat(40)}`, SPAM = `0x${"d".repeat(40)}`;
describe("Account networks", () => {
  const row = (hash: string, from: string, to: string, value: string, more = {}) => ({ hash, timestamp: "2015-09-28T08:24:43.000000Z", from: { hash: from, is_contract: false }, to: { hash: to, is_contract: to === T }, value, status: "ok", ...more });
  it("keeps what moved value and counts what it leaves out", async () => {
    const token = (hash: string, from: string, to: string, value: string, contract: string, log_index: number) => ({ transaction_hash: hash, timestamp: "2015-09-27T00:00:00Z", from: { hash: from }, to: { hash: to }, log_index, token: { address_hash: contract }, total: { value } });
    const get = async <X>(q: string) => ({ next_page_params: null, items: /\/transactions/.test(q) ? [row("1", B.toUpperCase().replace("0X", "0x"), A, "5"), row("2", A, B, "7", { status: "error" }), row("3", A, B, "0"), row("7", A, T, "0")]
      : /internal/.test(q) ? [] : [token("4", A, B, "9", T, 3), token("5", A, B, "0", T, 1), token("6", B, A, "99", SPAM, 1)] }) as X;
    const r = await readEvm(get, A, new Set([T]));
    expect(r.transfers.map((t) => [t.tx, t.from, t.kind, t.asset, t.amount])).toEqual([["1", B, "NATIVE", "", "5"], ["4", A, "TOKEN", T, "9"]]);
    expect(r).toMatchObject({ complete: true, busy: false, contracts: [T] });
    expect(r.notes.join(" ")).toMatch(/1 transfers of tokens outside.*1 token transfers of zero/);
    await expect(readEvm(async <X>() => ({ message: "Not found" }) as X, A, new Set())).rejects.toThrow("Not found");
  });
  it("reads page by page, and notices a stretch that neither end of the list covers", async () => {
    const serve = (total: number) => async <X>(q: string) => {
      const u = new URL(`http://x${q}`), asc = u.searchParams.get("order") === "asc", from = Number(u.searchParams.get("at") ?? 0);
      if (!u.pathname.endsWith("/transactions")) return { items: [], next_page_params: null } as X;
      const items = Array.from({ length: Math.min(50, total - from) }, (_, i) => row(String(asc ? from + i : total - 1 - from - i), B, A, "1"));
      return { items, next_page_params: from + 50 < total ? { at: from + 50, none: null } : null } as X;
    };
    expect(await readEvm(serve(120), A, new Set())).toMatchObject({ complete: true, busy: false, txsRead: 120 });
    expect(await readEvm(serve(500), A, new Set())).toMatchObject({ complete: true, busy: false, txsRead: 500 });
    expect(await readEvm(serve(900), A, new Set())).toMatchObject({ complete: false, busy: true, txsRead: 550, fromStart: true });
  });
  it("reads TRX and listed tokens on TRON", async () => {
    const me = "TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR", other = "TMmsrd6Fvd9Jd9puSVnanUt28LLzeG448T", usdt = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
    const token = { transaction_id: "k", block_timestamp: 2, from: other, to: me, value: "88", type: "Transfer", token_info: { address: usdt } };
    const get = async <T>(p: string) => ({ data: /trc20/.test(p) ? [token, { ...token }, { ...token, type: "Approval" }] : [{ txID: "n", block_timestamp: 1, ret: [{ contractRet: "SUCCESS" }], raw_data: { contract: [{ type: "TransferContract", parameter: { value: { owner_address: me, to_address: other, amount: 5 } } }] } }] }) as T;
    const r = await readTron(get, me, new Set([usdt]));
    expect(r.transfers.map((t) => [t.kind, t.n, t.from, t.amount])).toEqual([["TOKEN", 0, other, "88"], ["TOKEN", 1, other, "88"], ["NATIVE", 0, me, "5"]]);
  });
  it("reads SOL transfers, also inside other programs", async () => {
    const move = (source: string, destination: string, lamports: number) => ({ program: "system", parsed: { type: "transfer", info: { source, destination, lamports } } });
    const rpc = async <T>(m: string) => (m === "getTransaction" ? { blockTime: 10, meta: { err: null, innerInstructions: [{ instructions: [move("X", "me", 7)] }] }, transaction: { message: { instructions: [move("me", "Y", 5), move("X", "Z", 1), { program: "vote" }] } } } : [{ signature: "s", blockTime: 10, err: null }, { signature: "bad", blockTime: 9, err: {} }]) as T;
    const r = await readSolana(rpc, "me");
    expect(r.transfers.map((t) => [t.from, t.to, t.amount])).toEqual([["me", "Y", "5"], ["X", "me", "7"]]);
    expect(r.complete).toBe(true);
  });
});

describe("where the money came from", () => {
  const walk = (readings: [string, Reading][], known = none) => origins({ root: "W", opened: readings.map(([a]) => a), readings: new Map(readings), known, price });
  it("shares each step back in proportion, and only with money that came before", () => {
    const r = walk([
      ["W", read([pay("F", "W", 80, 10), pay("G", "W", 20, 10)])],
      // What F received after paying cannot be the source.
      ["F", read([pay(null, "F", 30, 5), pay("H", "F", 10, 5), pay("LATE", "F", 1000, 20)])],
    ]);
    expect(r.map((o) => [o.address, o.reason, Math.round(o.share * 100)])).toEqual([[NEW_COINS, "MINED", 60], ["H", "NOT_OPENED", 20], ["G", "NOT_OPENED", 20]]);
    expect(r[0].path).toEqual(["W", "F", NEW_COINS]);
  });
  it("stops at services, sanctioned and busy addresses, mixes, circles and empty histories, and always adds up", () => {
    const known = new Map<string, Known>([["EX", { name: "Exchange", kind: "EXCHANGE", source: "" }], ["S", { name: "S", kind: "SANCTIONED", source: "" }]]);
    const r = walk([
      ["W", read(["EX", "S", "BZ", "C", "NO"].map((a) => pay(a, "W", 10, 10)).concat(pay("MX", "W", 10, 10, { mixed: true })))],
      ["EX", read([pay("Q", "EX", 1, 1)])], ["BZ", read([pay("Q", "BZ", 1, 1)], { busy: true })], ["C", read([pay("W", "C", 5, 5)])], ["NO", read([])],
    ], known);
    expect(Object.fromEntries(r.map((o) => [o.address, o.reason]))).toEqual({ EX: "KNOWN", S: "SANCTIONED", BZ: "BUSY", MX: "MIXED", W: "CIRCULAR", NO: "NO_RECEIPTS" });
    expect(r.reduce((s, o) => s + o.share, 0)).toBeCloseTo(1);
  });
  it("ends at a contract, unless a person opened it", () => {
    const w = read([pay("K", "W", 10, 10)], { contracts: ["K"] });
    expect(walk([["W", w]])[0].reason).toBe("CONTRACT");
    expect(walk([["W", w], ["K", read([pay("H", "K", 1, 1)])]])[0]).toMatchObject({ address: "H", reason: "NOT_OPENED" });
    expect(nextSteps(w, "W", { direction: "BACK", limit: 99, width: 3, price, known: none })).toEqual([]);
  });
  it("chooses the next addresses by value, in time, and never through a service", () => {
    const r = read([pay("A", "W", 5, 5), pay("B", "W", 50, 5), pay("LATE", "W", 500, 50), pay("EX", "W", 900, 5), pay("W", "OUT", 9, 30)]);
    const known = new Map<string, Known>([["EX", { name: "", kind: "EXCHANGE", source: "" }]]);
    expect(nextSteps(r, "W", { direction: "BACK", limit: 10, width: 2, price, known })).toEqual([{ address: "B", limit: 5 }, { address: "A", limit: 5 }]);
    expect(nextSteps(r, "W", { direction: "FORWARD", limit: 10, width: 2, price, known })).toEqual([{ address: "OUT", limit: 30 }]);
  });
});

describe("drawing", () => {
  it("puts payers to the left, counts what it hides and never hides a sanctioned or an opened address", () => {
    const many = Array.from({ length: 12 }, (_, i) => pay(`p${i}`, "W", 100 - i));
    const known = new Map<string, Known>([["bad", { name: "", kind: "SANCTIONED", source: "" }]]);
    const input = { root: "W", opened: ["W", "p0"], readings: new Map([["W", read([...many, pay("bad", "W", 1), pay("W", "out", 5)])], ["p0", read([pay("deep", "p0", 3)])]]), known, price, minEur: 2 };
    const { nodes, edges } = draw(input);
    const level = Object.fromEntries(nodes.map((n) => [n.id, n.level]));
    expect(level).toMatchObject({ W: 0, p0: -1, out: 1, deep: -2, bad: -1 });
    expect(nodes.find((n) => n.id === "W")).toMatchObject({ hiddenIn: 4, hiddenOut: 0 });
    expect(edges.every((e) => e.from in level && e.to in level)).toBe(true);
  });
  it("keeps what has no price in view", () => {
    const { nodes } = draw({ root: "W", opened: ["W"], readings: new Map([["W", read([pay("A", "W", 5, 0, { asset: "unpriced" })])]]), known: none, price, minEur: 100 });
    expect(nodes).toHaveLength(2);
  });
});

describe("observations", () => {
  const keys = (r: Reading) => observe("W", r).map((o) => o.key);
  it("notices money that passes through, but not money that stays", () => {
    expect(keys(read([pay("A", "W", 100, 0), pay("W", "B", 95, DAY / 2)]))).toContain("PASS");
    expect(keys(read([pay("A", "W", 100, 0), pay("W", "B", 95, 3 * DAY)]))).not.toContain("PASS");
    // One payment cannot explain two receipts.
    expect(keys(read([pay("A", "W", 100, 0), pay("A", "W", 100, 1), pay("W", "B", 100, 2)]))).not.toContain("PASS");
  });
  it("notices bursts and long silences, the latter only in a whole history", () => {
    const out = Array.from({ length: 20 }, (_, i) => pay("W", `r${i}`, 1, i));
    expect(keys(read(out))).toContain("FAN_OUT");
    expect(keys(read(out.map((t, i) => ({ ...t, at: i * DAY * 2 }))))).not.toContain("FAN_OUT");
    const slept = [pay("A", "W", 5, 0), pay("W", "B", 5, 4 * 365.25 * DAY)];
    expect(keys(read(slept))).toContain("WOKE");
    expect(keys(read(slept, { complete: false }))).not.toContain("WOKE");
  });
});

it("takes only proper names from public tags", () => {
  const tag = (slug: string, name: string, tagType: string, ordinal = 0) => ({ slug, name, tagType, ordinal });
  expect(readTags({ addresses: { "0xAB": { tags: [tag("binance-14", "Binance 14", "name"), tag("binance-hot-wallet", "Binance: Hot Wallet", "name", 10), tag("exchange", "Exchange", "generic")] }, "0xCD": { tags: [tag("metamask-user", "Metamask User", "generic")] } } }))
    .toEqual([{ address: "0xab", name: "Binance: Hot Wallet", kind: "EXCHANGE" }]);
});
it("writes a CSV that a spreadsheet does not run", () => {
  expect(csv(["a"], [["=1+1"], ["-5.2"], ['x,"y'], [-3]])).toBe('a\r\n\'=1+1\r\n-5.2\r\n"x,""y"\r\n-3');
});
