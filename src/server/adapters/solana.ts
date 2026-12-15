import { base58 } from "@scure/base";
import { ProviderRejected, ProviderUnavailable, type HttpClient } from "../providers/client";
import { isOnCurve, normalizeSolana } from "../domain/address-solana";
import { solana } from "../../networks/solana";
import { gather, packs } from "./gather";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock, TokenReading } from "./types";

type Key = { pubkey: string; signer: boolean };
type Meta = { preBalances: number[]; postBalances: number[]; preTokenBalances?: { accountIndex: number }[] | null; postTokenBalances?: { accountIndex: number }[] | null };
type BlockTx = { transaction: { signatures: string[]; accountKeys: Key[] }; meta: Meta | null };
type RpcBlock = { blockhash: string; blockTime: number | null; transactions: BlockTx[] };
type ParsedTx = { transaction: { message: { accountKeys: Key[] } }; meta: Meta | null };
type Account = { lamports: number; owner: string; space: number };
type Listed = { signature: string; slot: number; blockTime: number | null; transactionIndex?: number };
type Effect = { pre: bigint; post: bigint; move: Movement | null };

const SYSTEM = "11111111111111111111111111111111";
const VOTE = "Vote111111111111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
/** Slots up to 39,800,000 have no time at the source. This one does: earlier activity gets this date, late but never early. */
const FIRST_DATED = { slot: 39_850_000, time: 1_602_092_656 };
/** Slots without a block come in short runs, because each leader owns four in a row. Further away it is missing data. */
const SKIP_WINDOW = 32;
const ACCOUNTS = 100;
const PAGE = 1000;
/** Any version: the parts read here are the same in all of them, and asking for less fails on blocks that hold newer ones. */
const VERSIONS = { maxSupportedTransactionVersion: 255 };
/** Codes of Agave for a server that is behind or cannot reach its archive, and the limit it reports inside a successful answer. */
const ARCHIVE_DOWN = -32019;
const WAIT = [429, -32005, -32014, -32016, ARCHIVE_DOWN];
const SKIPPED = [-32007, -32009];
const DAY_MS = 86_400_000;

class RpcError extends Error { constructor(message: string, readonly code: number) { super(message); } }
const dateOf = (slot: number, time: number | null) => {
  if (time === null && slot >= FIRST_DATED.slot) throw new Error(`Slot ${slot} has no time`);
  return new Date((time ?? FIRST_DATED.time) * 1000);
};
/** The source writes balances as JSON numbers, which are not exact above 2^53 (9 million SOL). */
const exactly = (n: number) => {
  if (!Number.isSafeInteger(n)) throw new Error("The balance is too large to be read exactly from this source");
  return BigInt(n);
};
/** Token accounts, mints, programs and nonce accounts hold data or belong to a program. */
const isWallet = (a: Account) => a.owner === SYSTEM && a.space === 0;

/**
 * The present state of an account comes from the network, and its past from the list of transactions that
 * name it. Being named is not a movement: each transaction is read, newest first, to see whether the address
 * signed and how its balance changed. Every balance must continue the next one exactly, so a transaction
 * missing from the list is noticed. An ordinary wallet cannot lose SOL without signing.
 */
export class SolanaAdapter implements ChainAdapter {
  readonly key = "solana";
  /** The source is asked for finalized data only. This margin covers servers that are behind. */
  readonly confirmations = 32;
  readonly blockBatch = 1;
  readonly balanceBatch = ACCOUNTS;
  readonly historyBatch = 5;
  readonly firstStep = 262_144;
  /** Slots, not blocks. 95 million in the year to December 2026 and getting faster, so this is a little more than a year. */
  readonly blocksPerYear = 100_000_000;

  /** One call per request: the source refuses groups of calls as a whole. */
  constructor(private readonly client: HttpClient, private readonly url: string, private readonly gatherMs = 40) {}

  normalize(address: string) { return normalizeSolana(address); }

  private async rpc<T>(method: string, params: unknown[], tries = 3): Promise<T> {
    const r = await this.client.post<{ result?: T; error?: { code: number; message: string } }>(this.url, { jsonrpc: "2.0", id: 1, method, params });
    // "Failed to query long-term storage; please try again" comes up now and then and passes at once.
    if (r.error?.code === ARCHIVE_DOWN && tries > 1) return this.rpc(method, params, tries - 1);
    if (r.error) {
      const message = `${method}: ${r.error.message}`.slice(0, 200);
      throw WAIT.includes(r.error.code) ? new ProviderUnavailable(`${this.client.key}: ${message}`) : new RpcError(message, r.error.code);
    }
    if (r.result === undefined) throw new Error(`${method}: unexpected answer`);
    return r.result;
  }

  async tip() { return this.rpc<number>("getSlot", [{ commitment: "finalized" }]); }

  private getBlock(slot: number) {
    return this.rpc<RpcBlock | null>("getBlock", [slot, { commitment: "finalized", encoding: "json", transactionDetails: "accounts", rewards: false, ...VERSIONS }]);
  }

  /**
   * A slot without a block is replaced by the next block, stored under its own slot, so the sample keeps its size
   * and no block is invented. If there is none nearby the source lacks that stretch: nothing is returned, and the
   * progress of the scan stays below 100%.
   */
  async blocks(heights: number[]): Promise<ScannedBlock[]> {
    const out = new Map<number, ScannedBlock>();
    for (const height of heights) {
      let slot = height;
      let b: RpcBlock | null = null;
      try { b = await this.getBlock(slot); } catch (e) {
        if (!(e instanceof RpcError && SKIPPED.includes(e.code))) throw e;
        const next = (await this.rpc<number[]>("getBlocks", [height + 1, height + SKIP_WINDOW, { commitment: "finalized" }]))[0];
        if (next === undefined) continue;
        slot = next;
        if (!out.has(slot)) b = await this.getBlock(slot);
      }
      if (b) out.set(slot, this.scan(slot, b));
      else if (!out.has(slot)) throw new Error(`Slot ${slot} is not available`);
    }
    return [...out.values()];
  }

  private scan(height: number, b: RpcBlock): ScannedBlock {
    const seen = new Map<string, string>();
    let txCount = 0;
    for (const { transaction: t, meta: m } of b.transactions) {
      // Without the effects of a transaction, only its signers are known.
      const changed = (i: number) => !!m && m.preBalances[i] !== m.postBalances[i];
      // Votes of validators only charge a fee. Other uses of the vote program, like withdrawing rewards, move more balances.
      if (t.accountKeys.some((k) => k.pubkey === VOTE) && t.accountKeys.filter((_, i) => changed(i)).length <= 1) continue;
      txCount++;
      const tokenAccounts = new Set([...(m?.preTokenBalances ?? []), ...(m?.postTokenBalances ?? [])].map((x) => x.accountIndex));
      t.accountKeys.forEach((k, i) => {
        // Accounts that are only named are left out: anyone can name any address.
        if ((k.signer || changed(i)) && !tokenAccounts.has(i) && !seen.has(k.pubkey) && isOnCurve(k.pubkey)) seen.set(k.pubkey, t.signatures[0]);
      });
    }
    return { height, hash: b.blockhash, time: dateOf(height, b.blockTime), txCount, unaddressed: 0, source: this.client.key, participants: [...seen].map(([address, tx]) => ({ address, tx })) };
  }

  private async accounts(addresses: string[]) {
    return (await this.rpc<{ value: (Account | null)[] }>("getMultipleAccounts", [addresses, { commitment: "finalized", encoding: "base64", dataSlice: { offset: 0, length: 0 } }])).value;
  }
  private readonly account = gather<string, Account | null>((all) => packs(all, ACCOUNTS), (list) => this.accounts(list), () => this.gatherMs);

  /** Accounts that are not wallets are left out. An account that does not exist (never used, or emptied) has a balance of zero. */
  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    const result = new Map<string, BalanceReading>();
    for (const list of packs(addresses, ACCOUNTS)) {
      try {
        (await this.accounts(list)).forEach((a, i) => {
          if (a && !(isWallet(a) && Number.isSafeInteger(a.lamports))) return;
          result.set(list[i], { balance: BigInt(a?.lamports ?? 0), totalReceived: null, txCount: null });
        });
      } catch (e) {
        // One address the source refuses fails the whole group: split to isolate it.
        if (!(e instanceof ProviderRejected || (e instanceof RpcError && e.code === -32602))) throw e;
        if (list.length === 1) continue;
        const half = list.length >> 1;
        for (const part of [list.slice(0, half), list.slice(half)]) for (const [k, v] of await this.balances(part)) result.set(k, v);
      }
    }
    return result;
  }

  /** Transactions that name the address, newest first. `ended`: the list reaches the oldest one. */
  private async listed(address: string, pages: number) {
    const list: Listed[] = [];
    for (let i = 0; i < pages; i++) {
      const page = await this.rpc<Listed[]>("getSignaturesForAddress", [address, { commitment: "finalized", limit: PAGE, ...(list.length && { before: list[list.length - 1].signature }) }]);
      list.push(...page);
      if (page.length < PAGE) return { list, ended: true };
    }
    return { list, ended: false };
  }

  /** What one transaction did to the address. Null when the source does not have it or it makes no sense for a wallet. */
  private async effect(address: string, x: Listed): Promise<Effect | null> {
    let t: ParsedTx | null = null;
    // Some servers behind the address answer null for transactions that the others do have.
    for (let i = 0; !t && i < 4; i++) t = await this.rpc<ParsedTx | null>("getTransaction", [x.signature, { commitment: "finalized", encoding: "jsonParsed", ...VERSIONS }]);
    const i = t ? t.transaction.message.accountKeys.findIndex((k) => k.pubkey === address) : -1;
    if (!t?.meta || i < 0) return null;
    const pre = exactly(t.meta.preBalances[i]);
    const post = exactly(t.meta.postBalances[i]);
    // The first account pays the fee, also when the transaction fails. A signature without any change (someone else
    // pays the fee, for example to move or sell tokens) is also an act of the owner, even if it brings SOL in.
    // Only an account signing its own creation is receiving.
    const { signer } = t.transaction.message.accountKeys[i];
    if (post < pre && !signer) return null;
    const spends = signer && (i === 0 || pre > 0n || post === 0n);
    return { pre, post, move: spends || post > pre ? { hash: x.signature, height: x.slot, time: dateOf(x.slot, x.blockTime), direction: spends ? "OUT" : "IN", amount: post - pre } : null };
  }

  async history(address: string, current: BalanceReading, exact = false): Promise<HistoryReading> {
    const none = { movements: [], firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null, neverSpent: null, complete: false, reconciled: false };
    const contract = (why: string): HistoryReading => ({ kind: "CONTRACT", ...none, notes: [`${why}, so it is not classified as a wallet.`] });
    if (!isOnCurve(address)) return contract("This address belongs to a program and has no key of its own");
    const account = await this.account(address);
    if (account && !isWallet(account)) return contract("This account holds data or belongs to a program");
    const balance = exactly(account?.lamports ?? 0);

    const { list, ended } = await this.listed(address, exact ? 10 : 3);
    if (!list.length) {
      if (balance > 0n) throw new Error("The account holds SOL but the source lists no transactions for it");
      return { kind: "ACCOUNT", ...none, maybeNewer: true, notes: ["The source lists no transactions for this address."], tokens: await this.tokens(address) };
    }

    const limit = exact ? 40 : 12;
    const notes: string[] = [];
    const moves: Movement[] = [];
    const spent = () => moves.some((m) => m.direction === "OUT");
    let expected = balance;
    let settled = true;
    let gap = false;
    let read = 0;
    // In bulk the last spend is enough. On request the rest is read too, up to the limit.
    for (; read < list.length && read < limit && (exact || !spent()); read++) {
      const e = await this.effect(address, list[read]);
      if (read === 0 && e?.post !== balance) {
        // A busy wallet may move while it is read. A quiet one must match: otherwise its latest movements are missing
        // from the list, and any date given here would overstate its inactivity.
        if (!e || dateOf(list[0].slot, list[0].blockTime).getTime() < Date.now() - DAY_MS) throw new Error("The latest transaction listed does not explain the present balance");
        settled = false;
      } else if (!e || e.post !== expected) { gap = true; break; }
      if (e.move) moves.push(e.move);
      expected = e.pre;
    }

    const all = ended && !gap && read === list.length;
    const incoming = moves.find((m) => m.direction === "IN");
    const outgoing = moves.find((m) => m.direction === "OUT");
    let start: bigint | null = all ? expected : null;
    let first: Movement | null = all ? moves.at(-1) ?? null : null;
    // First use: the oldest transaction that moved something. The very first ones may only name the address.
    if (ended && !gap && !all) for (let i = list.length - 1; !first && i >= read && i >= list.length - 3; i--) {
      const e = await this.effect(address, list[i]);
      if (!e) break;
      start ??= e.pre;
      first = e.move;
    }
    if (start !== 0n) first = null;
    if (first && !all) moves.push(first);

    const neverSpent = spent() ? false : all && start === 0n ? true : null;
    const complete = !!first && settled && !gap && (!!outgoing || neverSpent === true);
    const reconciled = complete && balance === current.balance;
    if (!settled || balance !== current.balance) notes.push("The balance moved while it was being analysed.");
    if (gap) notes.push("Some balance changes are not explained by the transactions the source lists: older dates are unknown.");
    if (!outgoing && !neverSpent) notes.push(`No spend was found in the latest ${read} transactions. Earlier activity could not be checked, so the last spend is unknown.`);
    if (!ended) notes.push(`Only the latest ${list.length} transactions were listed, so the first use is unknown.`);
    else if (!gap && !first) notes.push("The oldest transactions listed do not show where the balance began, so the first use is unknown.");
    if (complete && !all) notes.push("Only the transactions needed to date the first use and the last spend were read. Movements in between are not listed.");
    if (outgoing && !incoming) notes.push("The last receipt is older than the last spend and was not dated.");
    if (moves.some((m) => m.height! < FIRST_DATED.slot)) notes.push("Blocks before October 2020 carry no time: that activity is dated 7 October 2020, up to about seven months late.");
    return {
      kind: "ACCOUNT", movements: moves, firstActivityAt: first?.time ?? null, lastIncomingAt: incoming?.time ?? null, lastOutgoingAt: outgoing?.time ?? null,
      neverSpent, complete, reconciled, notes, tokens: await this.tokens(address), maybeNewer: !incoming && !outgoing,
      // A partial count would look like new spending at the next check.
      ...(all && complete && { sentCount: moves.filter((m) => m.direction === "OUT").length }),
    };
  }

  /** One request for every token account: address of the token, owner and amount are the first 72 bytes of each. */
  private async tokens(address: string): Promise<TokenReading[]> {
    const { value } = await this.rpc<{ value: { account: { data: [string, string] } }[] }>("getTokenAccountsByOwner", [address, { programId: TOKEN }, { commitment: "finalized", encoding: "base64", dataSlice: { offset: 0, length: 72 } }]);
    const held = new Map(solana.tokens.map((t) => [t.contract, 0n]));
    for (const { account } of value) {
      const data = Buffer.from(account.data[0], "base64");
      const mint = base58.encode(data.subarray(0, 32));
      const sum = held.get(mint);
      if (sum !== undefined) held.set(mint, sum + data.readBigUInt64LE(64));
    }
    return [...held].map(([contract, amount]) => ({ contract, amount }));
  }
}
