import { ProviderRejected, ProviderUnavailable, type HttpClient } from "../providers/client";
import { normalizeDogecoin } from "../domain/address-utxo";
import { parseDecimal } from "../domain/units";
import { collect } from "./bitcoin";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock } from "./types";

/** Amounts are read from text. The node's own "value" fields are floating point and are never used. */
type Row = { hash: string; block: number | null; time: number; balance_change: string; value_sent: string; p2pk?: true };
type Page = { summary: { confirmed_balance: string; confirmed_received: string; txs_sent: number; txs_total: number }; transactions: Row[] };
type RpcBlock = { hash: string; height: number; time: number; tx: { txid: string; vout: { scriptPubKey: { addresses?: string[] } }[] }[] };

const API = "https://dogechain.com/api/v3/address/";
const PAGE = 10;
/** Up to this many pages the whole history is read, so it can be added up against the balance. */
const READ_ALL = 5;
/** Pages read from the newest, at most, looking for the last receipt and the last spend. */
const MAX_PAGES = 12;
/** What a node answers when the problem is its allowance and not the question. */
const THROTTLED = /limit|quota|capacity|plan|too many|busy|timeout/i;
const koinu = (text: string) => parseDecimal(text, 8);

export class DogecoinAdapter implements ChainAdapter {
  readonly key = "dogecoin";
  readonly confirmations = 20;
  readonly blockBatch = 1;
  readonly balanceBatch = 25;
  readonly historyBatch = 10;
  readonly firstStep = 4096;
  readonly blocksPerYear = 525_600;

  /** `nodes`: [client, URL], the next one only when the previous cannot answer. */
  constructor(private readonly explorer: HttpClient, private readonly nodes: [HttpClient, string][]) {}

  normalize(address: string) { return normalizeDogecoin(address); }

  private async rpc<T>(method: string, ...params: unknown[]): Promise<T> {
    let fault: unknown;
    for (const [client, url] of this.nodes) {
      if (!(await client.available())) continue;
      try {
        const r = await client.post<{ result?: T; error?: { message: string } | null }>(url, { jsonrpc: "1.0", id: 1, method, params });
        if (r.result !== undefined && r.result !== null) return r.result;
        const text = `${method}: ${r.error?.message ?? "no result"}`;
        if (!THROTTLED.test(text)) fault ??= new Error(text);
      } catch (e) { if (!(e instanceof ProviderUnavailable || THROTTLED.test(String(e)))) fault ??= e; }
    }
    throw fault ?? new ProviderUnavailable("No Dogecoin node is available right now");
  }

  tip() { return this.rpc<number>("getblockcount"); }

  async blocks(heights: number[]) {
    const out: ScannedBlock[] = [];
    for (const h of heights) {
      const b = await this.rpc<RpcBlock>("getblock", await this.rpc<string>("getblockhash", h), 2);
      if (b.height !== h) throw new Error(`Block ${h}: the node answered with ${b.height}`);
      // Inputs only point to older transactions. Looking each one up would cost a request per input, so spenders
      // are not registered here: they are found in the blocks where they received.
      out.push(collect(h, b.hash, b.time, "dogecoin-rpc", b.tx.map((t) => ({ id: t.txid, ins: [], outs: t.vout.map(ownerOf) }))));
    }
    return out;
  }

  private async page(address: string, page: number) {
    const r = await this.explorer.get<{ data: Page }>(`${API}${address}?page=${page}`);
    if (!r.data?.summary || !Array.isArray(r.data.transactions)) throw new Error("Unexpected answer from Dogechain");
    return r.data;
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    const result = new Map<string, BalanceReading>();
    for (const a of addresses) {
      try {
        const { summary: s } = await this.page(a, 1);
        result.set(a, { balance: koinu(s.confirmed_balance), totalReceived: koinu(s.confirmed_received), txCount: s.txs_total });
      } catch (e) { if (!(e instanceof ProviderRejected && (e.status === 400 || e.status === 404))) throw e; }
    }
    return result;
  }

  async history(address: string, current: BalanceReading): Promise<HistoryReading> {
    const first = await this.page(address, 1);
    const { txs_total: total, txs_sent: sent } = first.summary;
    const pages = Math.max(1, Math.ceil(total / PAGE));
    const moves = new Map<string, Movement>();
    const rows = new Set<string>();
    let moved = false;
    const add = (p: Page) => {
      // A new transaction pushes the others to the next page: what was read no longer fits together.
      if (p.summary.txs_total !== total) moved = true;
      for (const t of p.transactions) {
        const id = `${t.hash}${t.p2pk ? "k" : ""}`;
        if (t.block === null || rows.has(id)) continue;
        rows.add(id);
        const same = moves.get(t.hash);
        // Change returning to the same address is part of a spend, not an incoming payment.
        const direction = koinu(t.value_sent) !== 0n || same?.direction === "OUT" ? "OUT" : "IN";
        moves.set(t.hash, { hash: t.hash, height: t.block, time: new Date(t.time * 1000), direction, amount: koinu(t.balance_change) + (same?.amount ?? 0n) });
      }
    };
    const has = (d: Movement["direction"]) => [...moves.values()].some((m) => m.direction === d);

    add(first);
    let read = 1;
    for (; read < pages && read < MAX_PAGES && !moved; read++) {
      if (pages > READ_ALL && has("IN") && (sent === 0 || has("OUT"))) break;
      add(await this.page(address, read + 1));
    }
    // Pages can be asked for in any order: the last one holds the first use.
    const recent = [...moves.values()];
    const tail = read < pages && !moved ? await this.page(address, pages) : null;
    if (tail) add(tail);
    if (!moves.size && current.balance > 0n) throw new Error("The address holds DOGE but the explorer lists no transactions for it");
    const all = !moved && read + (tail ? 1 : 0) === pages;

    const list = [...moves.values()].sort((a, b) => b.time.getTime() - a.time.getTime());
    // Spends between the pages read and the last page were not seen, so only the recent part can date the last one.
    const last = (d: Movement["direction"]) => (all ? list : recent).filter((m) => m.direction === d).reduce<Date | null>((s, m) => (s && s > m.time ? s : m.time), null);
    const reached = !moved && (!tail || tail.transactions.length > 0) && list.length > 0;
    const firstActivityAt = reached ? list.at(-1)!.time : null;
    const lastIncomingAt = last("IN");
    const lastOutgoingAt = last("OUT");
    const neverSpent = has("OUT") ? false : sent === 0;
    const complete = reached && (all || (lastIncomingAt !== null && (neverSpent || lastOutgoingAt !== null)));
    const reconciled = complete && all && rows.size === total && list.reduce((s, m) => s + m.amount, 0n) === current.balance;
    const notes: string[] = [];
    if (moved) notes.push("A new transaction arrived while the history was being read, so the first use is left unknown until the next check.");
    else if (!all) notes.push(`${rows.size} of ${total} transactions were read: the latest ones and the first ones.`);
    else if (!reconciled) notes.push("The listed transactions do not add up to the reported balance.");
    if (!neverSpent && !lastOutgoingAt) notes.push(`The last spend is not among the latest ${recent.length} transactions, so its date is unknown.`);
    if (!lastIncomingAt) notes.push(`The last receipt is not among the latest ${recent.length} transactions, so its date is unknown.`);
    return { kind: "ACCOUNT", movements: list, complete, reconciled, neverSpent, notes, firstActivityAt, lastIncomingAt, lastOutgoingAt };
  }
}

/** Bare multi-signature outputs name several addresses and belong to none of them alone. */
const ownerOf = (o: { scriptPubKey: { addresses?: string[] } }) => (o.scriptPubKey.addresses?.length === 1 ? o.scriptPubKey.addresses[0] : undefined);
