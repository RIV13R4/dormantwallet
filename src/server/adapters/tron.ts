import { ProviderUnavailable, type HttpClient } from "../providers/client";
import { log } from "../log";
import { normalizeTron, tronBytes } from "../domain/address-tron";
import { formatUnits } from "../domain/units";
import { tron } from "../../networks/tron";
import { gather, packs } from "./gather";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock, TokenReading } from "./types";

type Value = { owner_address?: string; to_address?: string; amount?: number; call_value?: number; frozen_balance?: number; new_contract?: { call_value?: number } };
type Ret = { contractRet?: string; fee?: number; withdraw_amount?: number; unfreeze_amount?: number; withdraw_expire_amount?: number };
type RawTx = { txID: string; ret?: Ret[]; raw_data?: { contract: { type: string; parameter: { value: Value } }[] }; raw_data_hex?: string };
type Tx = RawTx & { blockNumber: number; block_timestamp: number } & Omit<Ret, "contractRet" | "fee">;
type RawBlock = { blockID?: string; block_header: { raw_data: { number?: number; timestamp?: number } }; transactions?: RawTx[] };
/** A transfer made by a contract, "_" being TRX. */
type Inner = { tx_id: string; block_timestamp: number; data?: { rejected?: boolean; call_value?: Record<string, number> } };
type Amounts = Record<string, unknown>;
type Account = {
  address?: string; type?: string; create_time?: number; latest_opration_time?: number;
  frozen?: Amounts[]; frozenV2?: Amounts[]; unfrozenV2?: Amounts[]; account_resource?: Amounts;
} & Amounts;
type Page<T> = { data?: T[]; success?: boolean; error?: string; meta?: { fingerprint?: string } };
type Node = [HttpClient, string];

/** Block 0 carries no timestamp. This is the time of block 1. */
const START = 1_529_891_469_000;
/** Account records carry the time of the block before the one that changed them. */
const SLOT = 3000;
/** The index may run this much behind the state of the chain. */
const LAG = 5 * 60_000;
const PAGE = 200;
const BUSY = /credit|rate|limit|suspend|busy/i;

/*
 * Simulated contract creations: nothing is sent or stored. They read many accounts in one request and answer
 * in 32-byte words, while JSON numbers lose precision above 2^53. The addresses follow the code.
 */
/** for each word: word = BALANCE(word); return every word */
const READ_BALANCES = "601a380380601a600039805b60209003805131815280600b57f3";
/** for each pair (token, holder): pair = (token.balanceOf(holder), did the call succeed); return every pair */
const READ_TOKENS = "603e380380603e6040396370a0823160e01b600052805b6040900380606001516004526020816040016024600082515afa816060015280601657604001f3";
const ZERO = `41${"0".repeat(40)}`;
const TOKENS_PER_REQUEST = 180;
const word = (address: string) => tronBytes(address).padStart(64, "0");

/** Amounts of TRX in a transfer, exact even when the JSON number is not: the signed bytes are in the answer too. */
export function sun(n: number | undefined, hex?: string): bigint | null {
  if (n === undefined) return 0n;
  if (Number.isSafeInteger(n)) return BigInt(n);
  const m = /121541[0-9a-f]{40}18((?:[89a-f][0-9a-f])*[0-7][0-9a-f])/.exec(hex ?? "");
  if (!m) return null;
  return m[1].match(/../g)!.reduce((sum, b, i) => sum + (BigInt(parseInt(b, 16) & 0x7f) << BigInt(7 * i)), 0n);
}
const contractOf = (t: RawTx) => t.raw_data?.contract[0];
const worked = (t: RawTx) => (t.ret?.[0]?.contractRet ?? "SUCCESS") === "SUCCESS";
const timeOf = (t: { block_timestamp: number } | undefined) => t?.block_timestamp ?? 0;
const date = (ms: number) => (ms ? new Date(ms) : null);

/** What the sender's liquid balance changed by, transfers from inside contracts aside. null: this kind of transaction does not say. */
function ownerChange(t: Tx): bigint | null {
  const c = contractOf(t)!;
  const v = c.parameter.value;
  const r = { ...t, ...t.ret?.[0] };
  const fee = sun(r.fee)!;
  if (!worked(t)) return -fee;
  const known = (n: number | undefined, sign: bigint) => { const x = sun(n, t.raw_data_hex); return x === null ? null : sign * x - fee; };
  switch (c.type) {
    case "TransferContract": return known(v.amount, -1n);
    case "TriggerSmartContract": return known(v.call_value, -1n);
    case "CreateSmartContract": return known(v.new_contract?.call_value, -1n);
    case "FreezeBalanceContract": case "FreezeBalanceV2Contract": return known(v.frozen_balance, -1n);
    case "UnfreezeBalanceContract": return r.unfreeze_amount === undefined ? null : known(r.unfreeze_amount, 1n);
    case "WithdrawBalanceContract": return r.withdraw_amount === undefined ? null : known(r.withdraw_amount, 1n);
    case "WithdrawExpireUnfreezeContract": return r.withdraw_expire_amount === undefined ? null : known(r.withdraw_expire_amount, 1n);
    case "UnfreezeBalanceV2Contract": case "CancelAllUnfreezeV2Contract": return known(r.withdraw_expire_amount, 1n);
    case "TransferAssetContract": case "VoteWitnessContract": case "DelegateResourceContract": case "UnDelegateResourceContract":
    case "AccountUpdateContract": case "AccountPermissionUpdateContract": case "AccountCreateContract": case "AssetIssueContract": return -fee;
    default: return null;
  }
}

/**
 * TRON keeps an account for every address that was ever activated. Two things date a wallet:
 *  - its own record on chain: creation, and the last time the owner used bandwidth;
 *  - the TronGrid index: transactions sent, transactions received and transfers made by contracts.
 * Anything the owner signs (a vote, a claim, a token transfer, even a failed call) proves control of the
 * address, so it counts as outgoing, as the nonce does on Ethereum. Receiving never does.
 */
export class TronAdapter implements ChainAdapter {
  readonly key = "tron";
  readonly confirmations = 20;
  readonly blockBatch = 4;
  readonly balanceBatch = 300;
  readonly historyBatch = 10;
  readonly firstStep = 65_536;
  readonly blocksPerYear = 10_519_200;

  /** `nodes` serve present state, tried in order. `index` serves old blocks and histories. */
  constructor(private readonly nodes: Node[], private readonly index: Node, private readonly gatherMs = 40) {}

  normalize(address: string) { return normalizeTron(address); }

  private async ask<T>(pool: Node[], path: string, body: unknown, valid: (r: T) => boolean): Promise<T> {
    let last: unknown;
    let busy = false;
    for (const [i, [client, url]] of pool.entries()) {
      if (i < pool.length - 1 && !(await client.available())) { busy = true; continue; }
      try {
        const r = check(client, await client.post<T>(url + path, body));
        if (valid(r)) return r;
        throw new Error(`${client.key}${path}: unexpected answer ${JSON.stringify(r).slice(-160)}`);
      } catch (e) {
        last = e;
        busy ||= e instanceof ProviderUnavailable;
        log.debug({ provider: client.key, path, error: String(e).slice(0, 200) }, "node refused");
      }
    }
    // Another node could have answered, so this is a matter of waiting and not a fault of the request.
    throw busy && !(last instanceof ProviderUnavailable) ? new ProviderUnavailable(`TRON nodes are busy: ${String(last).slice(0, 160)}`) : last;
  }

  async tip() {
    const r = await this.ask<RawBlock>(this.nodes, "/wallet/getblock", { detail: false }, (b) => !!b.block_header?.raw_data.number);
    return r.block_header.raw_data.number!;
  }

  async blocks(heights: number[]): Promise<ScannedBlock[]> {
    const out: ScannedBlock[] = [];
    for (const height of heights) {
      const b = await this.ask<RawBlock>([this.index], "/wallet/getblockbynum", { num: height, visible: true }, (r) => !!r.blockID && (r.block_header?.raw_data.number ?? 0) === height);
      const seen = new Map<string, string>();
      const add = (a: string | undefined, tx: string) => { const n = a && normalizeTron(a); if (n && !seen.has(n)) seen.set(n, tx); };
      for (const t of b.transactions ?? []) {
        const c = contractOf(t);
        if (!c) continue;
        const v = c.parameter.value;
        add(v.owner_address, t.txID);
        // Token transfers, delegated resources and calls bring no TRX, and anyone can send them to any address.
        if (c.type === "TransferContract" && worked(t) && (v.amount ?? 0) > 0) add(v.to_address, t.txID);
      }
      out.push({
        height, hash: b.blockID!, time: new Date(b.block_header.raw_data.timestamp ?? START), txCount: b.transactions?.length ?? 0,
        unaddressed: 0, source: this.index[0].key, participants: [...seen].map(([address, tx]) => ({ address, tx })),
      });
    }
    return out;
  }

  /** Runs `code` over `words` and returns as many words as it was given. */
  private async simulate(code: string, words: string[]): Promise<bigint[]> {
    const r = await this.ask<{ constant_result?: string[] }>(this.nodes, "/wallet/triggerconstantcontract", { owner_address: ZERO, data: code + words.join("") },
      (x) => x.constant_result?.[0]?.length === words.length * 64);
    return r.constant_result![0].match(/.{64}/g)!.map((w) => BigInt(`0x${w}`));
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    const list = addresses.filter((a) => normalizeTron(a) === a);
    if (!list.length) return new Map();
    const values = await this.simulate(READ_BALANCES, list.map(word));
    // The burn address of the genesis block has a negative balance, which is no balance at all.
    return new Map(list.flatMap((a, i) => (values[i] >> 63n ? [] : [[a, { balance: values[i], totalReceived: null, txCount: null }] as const])));
  }

  /** Tokens of every wallet being analysed at this moment travel together. */
  private readonly tokensOf = gather<string, TokenReading[]>((all) => packs(all, Math.floor(TOKENS_PER_REQUEST / tron.tokens.length)), async (list) => {
    const r = await this.simulate(READ_TOKENS, list.flatMap((a) => tron.tokens.flatMap((t) => [word(t.contract), word(a)])));
    // A token that did not answer is left out, which is not the same as zero.
    return list.map((_, i) => tron.tokens.flatMap((t, k) => {
      const at = 2 * (i * tron.tokens.length + k);
      return r[at + 1] === 1n ? [{ contract: t.contract, amount: r[at] }] : [];
    }));
  }, () => this.gatherMs);

  /** Newest first, up to `max` pages. `whole`: the source has nothing else for this query. */
  private async list<T extends Tx | Inner>(address: string, what: string, query: string, max: number, enough: (page: T[]) => boolean = () => false) {
    const items: T[] = [];
    const [client, url] = this.index;
    let next = "";
    for (let i = 0; i < max; i++) {
      const r = check(client, await client.get<Page<T>>(`${url}/v1/accounts/${address}/${what}?only_confirmed=true&order_by=block_timestamp,desc&${query}${next}`));
      if (!r.success || !Array.isArray(r.data)) throw new Error(`${client.key}: unexpected answer ${JSON.stringify(r).slice(0, 160)}`);
      items.push(...r.data);
      if (!r.meta?.fingerprint) return { items, whole: true };
      if (enough(r.data)) break;
      next = `&fingerprint=${encodeURIComponent(r.meta.fingerprint)}`;
    }
    return { items, whole: false };
  }

  async history(address: string, current: BalanceReading, exact = false): Promise<HistoryReading> {
    const account = await this.ask<Account>(this.nodes, "/wallet/getaccount", { address, visible: true }, (r) => !!r && typeof r === "object" && (!Object.keys(r).length || !!r.address));
    const none = { movements: [], firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null };
    if (account.type === "Contract") {
      return { kind: "CONTRACT", ...none, neverSpent: null, complete: false, reconciled: false, notes: ["Smart contract: its activity does not follow account rules, so it is not classified."] };
    }
    const tokens = await this.tokensOf(address);
    if (!account.address) {
      const empty = current.balance === 0n;
      return {
        // The record of a destroyed contract disappears too, so nothing can be said about the past.
        kind: "ACCOUNT", ...none, neverSpent: null, complete: false, maybeNewer: true, reconciled: false, tokens,
        notes: [empty ? "The address has no account on chain: it was never activated, or it was a contract that was destroyed." : "The sources disagree: there is a balance but no account record yet."],
      };
    }

    const bytes = `41${tronBytes(address)}`;
    const me = (a?: string) => a === address || a?.toLowerCase() === bytes;
    const mine = (t: Tx) => me(contractOf(t)?.parameter.value.owner_address);
    const receipt = (t: Tx) => {
      const c = contractOf(t);
      return c?.type === "TransferContract" && worked(t) && me(c.parameter.value.to_address) && (c.parameter.value.amount ?? 0) > 0;
    };
    const max = exact ? 25 : 1;
    const all = await this.list<Tx>(address, "transactions", `limit=${PAGE}`, max);
    const inner = await this.list<Inner>(address, "internal-transactions", `only_to=true&limit=${PAGE}`, max);
    const arrivals = inner.items.filter((x) => !x.data?.rejected && (x.data?.call_value?._ ?? 0) > 0);
    // Before these times the two lists were not read.
    const from = all.whole ? 0 : timeOf(all.items.at(-1));
    const innerFrom = inner.whole ? 0 : timeOf(inner.items.at(-1));
    const notes: string[] = [];

    let sent = all.items.filter(mine);
    if (!sent.length && !all.whole) sent = (await this.list<Tx>(address, "transactions", "only_from=true&limit=20", 1)).items.filter(mine);
    const listed = timeOf(sent[0]);
    const recorded = account.latest_opration_time ?? 0;
    const behind = recorded > listed + LAG;
    const lastOut = behind ? recorded + SLOT : listed;
    if (behind) notes.push("The account record shows an action of the owner that the transaction index does not have. Its date is used; receipts may be missing too.");

    // TRX that comes back inside a transaction of the owner belongs to that transaction.
    const own = new Set(sent.map((t) => t.txID));
    const received = arrivals.filter((x) => !own.has(x.tx_id));
    let direct = all.items.find(receipt);
    let proven = true;
    const bound = Math.max(lastOut, timeOf(received[0]));
    if (!direct && from > bound) {
      const older = await this.list<Tx>(address, "transactions", `only_to=true&limit=${PAGE}&max_timestamp=${from}&min_timestamp=${bound}`, exact ? 25 : 5, (page) => page.some(receipt));
      direct = older.items.find(receipt);
      proven = !!direct || older.whole;
    }
    const lastIn = Math.max(timeOf(direct), timeOf(received[0]));
    if (innerFrom > Math.max(lastOut, lastIn)) proven = false;
    if (!proven) notes.push("Too many token transfers on top: the last receipt of TRX was not reached. It may be recent, so the wallet may have moved later than shown.");
    else if (!lastIn) notes.push(lastOut ? "No receipt of TRX after the last action of the owner was found, and older ones were not dated." : "No receipt of TRX was found in the index.");

    let first = account.create_time ? account.create_time + SLOT : 0;
    const oldest = all.whole ? timeOf(all.items.at(-1)) : 0;
    if (oldest && (!first || Math.abs(oldest - first) < 60_000)) first = oldest;
    if (!account.create_time) notes.push("The account record has no creation date, so the first use may be older.");

    const movements = new Map<string, Movement>();
    let known = true;
    const add = (hash: string, height: number | null, time: number, direction: "IN" | "OUT", amount: bigint | null) => {
      if (amount === null) { known = false; return; }
      movements.set(hash, { hash, height, time: new Date(time), direction, amount: amount + (movements.get(hash)?.amount ?? 0n) });
    };
    for (const t of new Map([...all.items, ...sent, ...(direct ? [direct] : [])].map((x) => [x.txID, x])).values()) {
      // A call may have paid something back, so its net amount needs the transfers of that time.
      if (mine(t)) add(t.txID, t.blockNumber, t.block_timestamp, "OUT", contractOf(t)!.type === "TriggerSmartContract" && t.block_timestamp <= innerFrom ? null : ownerChange(t));
      else if (receipt(t)) add(t.txID, t.blockNumber, t.block_timestamp, "IN", sun(contractOf(t)!.parameter.value.amount, t.raw_data_hex));
    }
    const outside = new Set(sent.filter((t) => !movements.has(t.txID)).map((t) => t.txID));
    for (const x of arrivals) {
      // Older ones might belong to a transaction of the owner that was not read.
      if ((x.block_timestamp < from && !own.has(x.tx_id)) || outside.has(x.tx_id)) continue;
      const before = movements.get(x.tx_id);
      const amount = sun(x.data!.call_value!._);
      if (amount === null && before) movements.delete(x.tx_id);
      add(x.tx_id, before?.height ?? null, x.block_timestamp, before?.direction ?? "IN", amount);
    }

    const whole = all.whole && inner.whole;
    const reconciled = whole && known && !behind && [...movements.values()].reduce((s, m) => s + m.amount, 0n) === current.balance;
    if (!whole) notes.push("Only the newest part of the history was listed. First use comes from the account record.");
    else if (!reconciled) notes.push("The listed movements do not add up to the balance.");
    const staked = stake(account);
    if (staked) notes.push(`Besides the balance, ${formatUnits(staked, tron.decimals)} TRX are staked, delegated or being unstaked.`);
    return {
      kind: "ACCOUNT", movements: [...movements.values()].sort((a, b) => b.time.getTime() - a.time.getTime()),
      firstActivityAt: date(first), lastIncomingAt: date(lastIn), lastOutgoingAt: date(lastOut), neverSpent: !lastOut,
      complete: proven && !behind && !!account.create_time, maybeNewer: !proven || (!lastIn && !lastOut), reconciled, notes, tokens, toleranceMs: LAG,
      ...(all.whole && !behind && { sentCount: sent.length }),
    };
  }
}

/** TronGrid reports a full allowance inside the answer, not always with its own HTTP status. */
function check<T>(client: HttpClient, r: T): T {
  const error = (r as { Error?: unknown } | null)?.Error;
  if (!error) return r;
  const text = `${client.key}: ${String(error).slice(0, 200)}`;
  throw BUSY.test(text) ? new ProviderUnavailable(text) : new Error(text);
}

/** TRX of the owner that is not liquid: staked under the old and the new rules, lent as resources, or waiting to be released. */
function stake(a: Account): bigint {
  const add = (o: unknown, ...keys: string[]) => keys.reduce((s, k) => { const n = (o as Amounts | undefined)?.[k]; return s + (typeof n === "number" ? sun(n) ?? 0n : 0n); }, 0n);
  const r = a.account_resource;
  return [...(a.frozen ?? []), ...(a.frozenV2 ?? []), ...(a.unfrozenV2 ?? [])].reduce<bigint>((s, f) => s + add(f, "frozen_balance", "amount", "unfreeze_amount"), 0n)
    + add(r?.frozen_balance_for_energy, "frozen_balance")
    + add(a, "delegated_frozen_balance_for_bandwidth", "delegated_frozenV2_balance_for_bandwidth") + add(r, "delegated_frozen_balance_for_energy", "delegated_frozenV2_balance_for_energy");
}
