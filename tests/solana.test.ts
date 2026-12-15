import { describe, expect, it } from "vitest";
import { base58 } from "@scure/base";
import { ed25519 } from "@noble/curves/ed25519.js";
import { SolanaAdapter } from "@/server/adapters/solana";
import { isOnCurve, normalizeSolana } from "@/server/domain/address-solana";
import { ProviderRejected, ProviderUnavailable } from "@/server/providers/client";
import { solana } from "@/networks/solana";
import { FakeClient } from "./fake";

// Synthetic addresses: small multiples of the base point of the curve, and a point outside it.
const key = (n: number) => base58.encode(ed25519.Point.BASE.multiply(BigInt(n)).toBytes());
const [ME, OTHER, THIRD, TOKEN_ACCOUNT] = [2, 3, 4, 5].map(key);
const PDA = Array.from({ length: 50 }, (_, i) => base58.encode(new Uint8Array(32).fill(i + 1))).find((a) => !isOnCurve(a))!;
const SYSTEM = "11111111111111111111111111111111";
const VOTE = "Vote111111111111111111111111111111111111111";
const T = 1_650_000_000;
const SLOT = 130_000_000;

type Call = { method: string; params: [unknown, Record<string, unknown>?] };
type Row = [address: string, pre: number, post: number, signer?: boolean];
type Tx = { id: string; slot?: number; time?: number | null; rows: Row[]; tokens?: number[] };
const fail = (code: number, message = "refused") => ({ error: { code, message } });
const ok = (result: unknown) => ({ result });
const meta = (t: Tx) => ({ preBalances: t.rows.map((r) => r[1]), postBalances: t.rows.map((r) => r[2]), preTokenBalances: [], postTokenBalances: (t.tokens ?? []).map((accountIndex) => ({ accountIndex })) });
const keys = (t: Tx) => t.rows.map(([pubkey, , , signer = false]) => ({ pubkey, signer }));
const adapter = (route: (c: Call) => unknown) => {
  const client = new FakeClient("sol", (_, body) => route(body as Call));
  return { client, a: new SolanaAdapter(client, "http://sol", 0) };
};
const wallet = (lamports: number, owner = SYSTEM, space = 0) => ({ lamports, owner, space });
const reading = (balance: bigint) => ({ balance, totalReceived: null, txCount: null });

/** A source holding these transactions of ME, newest first. */
function chain(balance: number, txs: Tx[], over: (c: Call) => unknown = () => undefined) {
  const list = txs.map((t, i) => ({ signature: t.id, slot: t.slot ?? SLOT - i, blockTime: t.time === undefined ? T - i * 86_400 : t.time }));
  return adapter((c) => over(c) ?? {
    getMultipleAccounts: () => ok({ value: [wallet(balance)] }),
    getTokenAccountsByOwner: () => ok({ value: [] }),
    getSignaturesForAddress: () => {
      const from = list.findIndex((x) => x.signature === c.params[1]!.before) + 1;
      return ok(list.slice(from, from + (c.params[1]!.limit as number)));
    },
    getTransaction: () => { const t = txs.find((x) => x.id === c.params[0]); return ok(t ? { transaction: { message: { accountKeys: keys(t) } }, meta: meta(t) } : null); },
  }[c.method]!());
}
const day = (n: number) => new Date((T - n * 86_400) * 1000);

describe("Solana addresses", () => {
  it("accepts 32 bytes in base58 and keeps upper and lower case", () => {
    expect(normalizeSolana(` ${ME} `)).toBe(ME);
    for (const bad of ["", "0x00", ME.slice(0, -4), `${ME}1`, "1".repeat(33), ME.replace(/.$/, "0")]) expect(normalizeSolana(bad)).toBeNull();
  });
  it("tells keys from addresses derived by programs", () => {
    expect(isOnCurve(ME)).toBe(true);
    expect(isOnCurve(PDA)).toBe(false);
  });
  it("lists only valid token addresses", () => {
    for (const t of solana.tokens) expect(normalizeSolana(t.contract)).toBe(t.contract);
  });
});

describe("Solana blocks", () => {
  const block = (txs: Tx[], blockTime: number | null = T) => ok({ blockhash: "h", blockTime, transactions: txs.map((t) => ({ transaction: { signatures: [t.id], accountKeys: keys(t) }, meta: meta(t) })) });
  it("takes signers and changed balances, without votes, token accounts, programs' addresses or mere mentions", async () => {
    const { a } = adapter(() => block([
      { id: "vote", rows: [[key(9), 10, 5, true], [key(8), 7, 7], [VOTE, 1, 1]] },
      { id: "withdraw", rows: [[key(7), 10, 5, true], [key(8), 7, 2], [THIRD, 0, 5], [VOTE, 1, 1]] },
      { id: "pay", rows: [[ME, 10, 5, true], [OTHER, 0, 4], [key(6), 3, 3], [TOKEN_ACCOUNT, 0, 1], [PDA, 0, 1]], tokens: [3] },
    ]));
    const [b] = await a.blocks([SLOT]);
    expect(b).toMatchObject({ height: SLOT, hash: "h", time: new Date(T * 1000), txCount: 2 });
    expect(b.participants).toEqual([[key(7), "withdraw"], [key(8), "withdraw"], [THIRD, "withdraw"], [ME, "pay"], [OTHER, "pay"]].map(([address, tx]) => ({ address, tx })));
  });
  it("takes only the signers when the source lacks the effects of a transaction", async () => {
    const { a } = adapter(() => ok({ blockhash: "h", blockTime: T, transactions: [{ transaction: { signatures: ["x"], accountKeys: [{ pubkey: ME, signer: true }, { pubkey: OTHER, signer: false }] }, meta: null }] }));
    expect((await a.blocks([SLOT]))[0].participants).toEqual([{ address: ME, tx: "x" }]);
  });
  it("moves on to the next block when a slot was skipped, under its own slot", async () => {
    const { a } = adapter((c) => (c.method === "getBlocks" ? ok([SLOT + 4, SLOT + 5]) : c.params[0] === SLOT ? fail(-32009) : block([])));
    expect((await a.blocks([SLOT])).map((b) => b.height)).toEqual([SLOT + 4]);
  });
  it("does not count a stretch the source lacks as read", async () => {
    const { a } = adapter((c) => (c.method === "getBlocks" ? ok([]) : fail(-32009)));
    expect(await a.blocks([SLOT])).toEqual([]);
  });
  it("dates old slots without a time late, never early, and refuses recent ones", async () => {
    const { a } = adapter(() => block([], null));
    expect((await a.blocks([1_000_000]))[0].time).toEqual(new Date("2020-10-07T17:44:16Z"));
    await expect(a.blocks([SLOT])).rejects.toThrow("no time");
  });
  it("waits when the source is resting or complains inside a successful answer", async () => {
    await expect(adapter(() => { throw new ProviderUnavailable("resting"); }).a.blocks([1])).rejects.toBeInstanceOf(ProviderUnavailable);
    await expect(adapter(() => fail(429, "Too many requests for a specific RPC call")).a.blocks([1])).rejects.toBeInstanceOf(ProviderUnavailable);
    let down = 2;
    expect(await adapter(() => (down-- > 0 ? fail(-32019) : block([]))).a.blocks([SLOT])).toHaveLength(1);
    const archive = adapter(() => fail(-32019));
    await expect(archive.a.blocks([1])).rejects.toBeInstanceOf(ProviderUnavailable);
    expect(archive.client.calls).toHaveLength(3);
    const other = adapter(() => fail(-32004)).a.blocks([1]);
    await expect(other).rejects.toThrow("getBlock");
    await expect(other).rejects.not.toBeInstanceOf(ProviderUnavailable);
  });
});

describe("Solana balances", () => {
  it("keeps wallets and closed accounts, and leaves out what is not a wallet or cannot be read exactly", async () => {
    const { a } = adapter(() => ok({ value: [wallet(5), null, wallet(5, "SomeProgram"), wallet(5, SYSTEM, 80), wallet(2 ** 53)] }));
    expect([...(await a.balances([ME, OTHER, THIRD, TOKEN_ACCOUNT, key(6)]))].map(([k, v]) => [k, v.balance])).toEqual([[ME, 5n], [OTHER, 0n]]);
  });
  it("isolates an address the source refuses", async () => {
    for (const refuse of [() => fail(-32602), () => { throw new ProviderRejected("bad", 400); }]) {
      const { a } = adapter((c) => ((c.params[0] as string[]).includes("bad") ? refuse() : ok({ value: (c.params[0] as string[]).map(() => wallet(1)) })));
      expect([...(await a.balances([ME, "bad", OTHER])).keys()]).toEqual([ME, OTHER]);
    }
  });
  it("does not mistake a resting source for a refusal", async () => {
    await expect(adapter(() => fail(-32005)).a.balances([ME, OTHER])).rejects.toBeInstanceOf(ProviderUnavailable);
  });
});

describe("Solana history", () => {
  const received = (id: string, pre: number, post: number, more: Partial<Tx> = {}): Tx => ({ id, rows: [[OTHER, 900, 800, true], [ME, pre, post]], ...more });
  const named = (id: string, at: number): Tx => ({ id, rows: [[OTHER, 900, 800, true], [ME, at, at]] });
  const paid = (id: string, pre: number, post: number, more: Partial<Tx> = {}): Tx => ({ id, rows: [[ME, pre, post, true], [OTHER, 0, 1]], ...more });

  it("dates first use, last receipt and last spend, and checks them against the balance", async () => {
    const { a } = chain(70, [received("dust", 69, 70), named("spam", 69), paid("spend", 100, 69), received("in", 0, 100)]);
    const h = await a.history(ME, reading(70n), true);
    expect(h).toMatchObject({ kind: "ACCOUNT", complete: true, reconciled: true, neverSpent: false, sentCount: 1, firstActivityAt: day(3), lastIncomingAt: day(0), lastOutgoingAt: day(2) });
    expect(h.movements.map((m) => [m.hash, m.direction, m.amount])).toEqual([["dust", "IN", 1n], ["spend", "OUT", -31n], ["in", "IN", 100n]]);
  });
  it("in bulk reads only what the key dates need", async () => {
    const { a, client } = chain(69, [paid("spend", 100, 69), received("b", 50, 100), received("a", 0, 50), named("before", 0)]);
    const h = await a.history(ME, reading(69n));
    expect(h).toMatchObject({ complete: true, firstActivityAt: day(2), lastIncomingAt: null, lastOutgoingAt: day(0) });
    expect(h.sentCount).toBeUndefined();
    expect(client.calls).toHaveLength(6);
  });
  it("never takes receipts or strangers naming the wallet for a spend", async () => {
    const h = await chain(102, [named("x", 102), received("d2", 101, 102), received("d1", 100, 101), received("in", 0, 100)]).a.history(ME, reading(102n));
    expect(h).toMatchObject({ neverSpent: true, complete: true, reconciled: true, lastOutgoingAt: null, lastIncomingAt: day(1), firstActivityAt: day(3) });
  });
  it("says that newer activity may exist when the transactions read only name the wallet", async () => {
    const spam = Array.from({ length: 15 }, (_, i) => named(`n${i}`, 100));
    expect(await chain(100, [...spam, received("in", 0, 100)]).a.history(ME, reading(100n))).toMatchObject({ complete: false, maybeNewer: true, lastIncomingAt: null, lastOutgoingAt: null });
    expect((await chain(100, [received("in", 0, 100)]).a.history(ME, reading(100n))).maybeNewer).toBe(false);
  });
  it("leaves the last spend unknown when too many receipts hide it", async () => {
    const dust = Array.from({ length: 30 }, (_, i) => received(`d${i}`, 129 - i, 130 - i));
    const h = await chain(130, [...dust, received("in", 0, 100)]).a.history(ME, reading(130n));
    expect(h).toMatchObject({ neverSpent: null, lastOutgoingAt: null, complete: false, reconciled: false, lastIncomingAt: day(0), firstActivityAt: day(30) });
    expect(h.notes.join()).toContain("last spend is unknown");
  });
  it("counts the fee of a failed transaction and a signature without change as spending, but not signing one's own creation", async () => {
    expect(await chain(95, [paid("failed", 100, 95), received("in", 0, 100)]).a.history(ME, reading(95n))).toMatchObject({ neverSpent: false, lastOutgoingAt: day(0) });
    const signer = (id: string, pre: number, post: number): Tx => ({ id, rows: [[OTHER, 900, 800, true], [ME, pre, post, true]] });
    expect(await chain(100, [signer("sponsored", 100, 100), received("in", 0, 100)]).a.history(ME, reading(100n))).toMatchObject({ neverSpent: false, lastOutgoingAt: day(0) });
    // Someone else paid the fee and SOL came in, for example for tokens sold: the owner signed all the same.
    expect(await chain(150, [signer("sold", 100, 150), received("in", 0, 100)]).a.history(ME, reading(150n))).toMatchObject({ neverSpent: false, lastOutgoingAt: day(0) });
    expect(await chain(100, [signer("created", 0, 100)]).a.history(ME, reading(100n))).toMatchObject({ neverSpent: true, lastIncomingAt: day(0) });
  });
  it("leaves the first use unknown when the list is cut or does not start from zero", async () => {
    const many = [paid("spend", 100, 99), ...Array.from({ length: 3100 }, (_, i) => named(`n${i}`, 100))];
    const cut = await chain(99, many).a.history(ME, reading(99n));
    expect(cut).toMatchObject({ complete: false, firstActivityAt: null, lastOutgoingAt: day(0), neverSpent: false });
    expect(cut.notes.join()).toContain("latest 3000 transactions");
    expect(await chain(9, [received("later", 5, 9)]).a.history(ME, reading(9n))).toMatchObject({ complete: false, firstActivityAt: null, neverSpent: null, lastIncomingAt: day(0) });
  });
  it("notices transactions missing from the list", async () => {
    const h = await chain(100, [received("b", 60, 100), received("a", 0, 90)]).a.history(ME, reading(100n));
    expect(h).toMatchObject({ complete: false, reconciled: false, neverSpent: null, lastOutgoingAt: null, firstActivityAt: null, lastIncomingAt: day(0) });
    // The newest ones are missing: no date can be given at all.
    await expect(chain(50, [received("a", 0, 90)]).a.history(ME, reading(50n))).rejects.toThrow("does not explain");
    await expect(chain(50, []).a.history(ME, reading(50n))).rejects.toThrow("no transactions");
  });
  it("asks again for a transaction that only some servers have, and gives up after a few times", async () => {
    let nulls = 2;
    const some = chain(69, [paid("spend", 100, 69), received("in", 0, 100)], (c) => (c.method === "getTransaction" && nulls-- > 0 ? ok(null) : undefined));
    expect(await some.a.history(ME, reading(69n))).toMatchObject({ complete: true, lastOutgoingAt: day(0) });
    const never = chain(100, [received("b", 60, 100), paid("lost", 80, 60), received("a", 0, 80)], (c) => (c.params[0] === "lost" ? ok(null) : undefined));
    expect(await never.a.history(ME, reading(100n))).toMatchObject({ complete: false, neverSpent: null, lastOutgoingAt: null, lastIncomingAt: day(0) });
  });
  it("accepts a busy wallet that moves while it is read, without calling it complete", async () => {
    // Read in full, but not the balance that was stored before.
    expect(await chain(100, [received("in", 0, 100)]).a.history(ME, reading(90n))).toMatchObject({ complete: true, reconciled: false });
    const now = Math.floor(Date.now() / 1000);
    const h = await chain(50, [paid("a", 100, 90, { time: now - 60 }), received("in", 0, 100)]).a.history(ME, reading(50n));
    expect(h).toMatchObject({ complete: false, reconciled: false, neverSpent: false, lastOutgoingAt: new Date((now - 60) * 1000) });
  });
  it("does not classify addresses of programs or accounts with data", async () => {
    const pda = adapter(() => { throw new Error("no request needed"); });
    expect(await pda.a.history(PDA, reading(1n))).toMatchObject({ kind: "CONTRACT", neverSpent: null, firstActivityAt: null });
    expect(await adapter(() => ok({ value: [wallet(1, SYSTEM, 80)] })).a.history(ME, reading(1n))).toMatchObject({ kind: "CONTRACT" });
  });
  it("shows an emptied account with its past, and an unused one without any claim", async () => {
    const closed = chain(0, [paid("out", 100, 0), received("in", 0, 100)], (c) => (c.method === "getMultipleAccounts" ? ok({ value: [null] }) : undefined));
    expect(await closed.a.history(ME, reading(0n))).toMatchObject({ complete: true, reconciled: true, lastOutgoingAt: day(0), firstActivityAt: day(1) });
    expect(await chain(0, []).a.history(ME, reading(0n))).toMatchObject({ complete: false, neverSpent: null, firstActivityAt: null });
  });
  it("says when a date is late because old blocks have no time", async () => {
    const h = await chain(100, [received("in", 0, 100, { slot: 9_000_000, time: null })]).a.history(ME, reading(100n));
    expect(h).toMatchObject({ complete: true, firstActivityAt: new Date("2020-10-07T17:44:16Z") });
    expect(h.notes.join()).toContain("carry no time");
  });
  it("adds up token accounts of the same token and ignores unknown ones", async () => {
    const row = (mint: string, amount: bigint) => {
      const data = Buffer.alloc(72);
      data.set(base58.decode(mint));
      data.writeBigUInt64LE(amount, 64);
      return { account: { data: [data.toString("base64"), "base64"] } };
    };
    const usdc = solana.tokens[0].contract;
    const big = 2n ** 60n + 1n;
    const { a } = chain(100, [received("in", 0, 100)], (c) => (c.method === "getTokenAccountsByOwner" ? ok({ value: [row(usdc, big), row(usdc, 1n), row(OTHER, 7n)] }) : undefined));
    expect((await a.history(ME, reading(100n))).tokens).toEqual(solana.tokens.map((t) => ({ contract: t.contract, amount: t.contract === usdc ? big + 1n : 0n })));
  });
  it("stops when the source rests halfway", async () => {
    const { a } = chain(100, [received("in", 0, 100)], (c) => (c.method === "getTransaction" ? fail(429) : undefined));
    await expect(a.history(ME, reading(100n))).rejects.toBeInstanceOf(ProviderUnavailable);
  });
});
