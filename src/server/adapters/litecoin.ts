import { ProviderRejected, type HttpClient } from "../providers/client";
import { normalizeLitecoin } from "../domain/address-utxo";
import { collect, esploraMove, type EsploraTx, type Head, type Output } from "./bitcoin";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock } from "./types";

type Stats = { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };

const BASE = "https://litecoinspace.org/api";
const PAGE = 25;
const MAX_PAGES = 6;

/** Litecoin through one Esplora instance. Same transaction format as Bitcoin, without a source that answers in batches. */
export class LitecoinAdapter implements ChainAdapter {
  readonly key = "litecoin";
  readonly confirmations = 6;
  readonly blockBatch = 1;
  readonly balanceBatch = 25;
  readonly historyBatch = 10;
  readonly firstStep = 2048;
  readonly blocksPerYear = 210_384;

  constructor(private readonly explorer: HttpClient) {}

  normalize(address: string) { return normalizeLitecoin(address); }

  private get<T>(path: string) { return this.explorer.get<T>(BASE + path); }

  tip() { return this.get<number>("/blocks/tip/height"); }

  async blocks(heights: number[]) {
    const out: ScannedBlock[] = [];
    for (const h of heights) {
      const b = (await this.get<Head[]>(`/blocks/${h}`)).find((x) => x.height === h);
      if (!b) throw new Error(`Block ${h} not found`);
      const txs: EsploraTx[] = [];
      for (let i = 0; i < b.tx_count; i += PAGE) txs.push(...(await this.get<EsploraTx[]>(`/block/${b.id}/txs/${i}`)));
      if (txs.length !== b.tx_count) throw new Error(`Block ${h}: ${txs.length} of ${b.tx_count} transactions received`);
      out.push(collect(h, b.id, b.timestamp, this.explorer.key, txs.map((t) => ({
        id: t.txid, ins: t.vin.map((i) => ownerOf(i.prevout)), outs: t.vout.map(ownerOf),
      }))));
    }
    return out;
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    const result = new Map<string, BalanceReading>();
    for (const a of addresses) {
      try {
        const { chain_stats: s } = await this.get<{ chain_stats: Stats }>(`/address/${a}`);
        // Lifetime totals of an exchange can be too big for a JSON number. Its unspent outputs never are.
        const exact = Number.isSafeInteger(s.funded_txo_sum) && Number.isSafeInteger(s.spent_txo_sum);
        result.set(a, {
          balance: exact ? BigInt(s.funded_txo_sum) - BigInt(s.spent_txo_sum) : await this.unspent(a),
          totalReceived: exact ? BigInt(s.funded_txo_sum) : null, txCount: s.tx_count,
        });
      } catch (e) { if (!refused(e)) throw e; }
    }
    return result;
  }

  private async unspent(address: string) {
    const list = await this.get<{ value: number; status: { confirmed: boolean } }[]>(`/address/${address}/utxo`);
    return list.reduce((s, x) => (x.status.confirmed ? s + BigInt(x.value) : s), 0n);
  }

  async history(address: string, current: BalanceReading): Promise<HistoryReading> {
    const unspent = current.totalReceived === null ? null : current.totalReceived === current.balance;
    const moves: Movement[] = [];
    let complete = false;
    // Short histories are read to the end even when the last receipt and spend are already known.
    const short = current.txCount !== null && current.txCount < PAGE * MAX_PAGES;
    const has = (d: Movement["direction"]) => moves.some((m) => m.direction === d);
    for (let page = 0, after = ""; page < MAX_PAGES; page++) {
      const txs = await this.get<EsploraTx[]>(`/address/${address}/txs/chain${after}`);
      moves.push(...txs.map((t) => esploraMove(t, address)));
      if (txs.length < PAGE) { complete = true; break; }
      if (!short && has("IN") && (unspent === true || has("OUT"))) break;
      after = `/${txs[txs.length - 1].txid}`;
    }
    if (!moves.length && current.balance > 0n) throw new Error("The address holds LTC but the explorer lists no transactions for it");
    // A short page ends the list, but only the count of the explorer proves that nothing is missing.
    if (current.txCount !== null && moves.length < current.txCount) complete = false;
    moves.sort((a, b) => b.time.getTime() - a.time.getTime());
    const reconciled = complete && moves.reduce((s, m) => s + m.amount, 0n) === current.balance;
    const notes: string[] = [];
    if (!complete) notes.push(`Only the latest ${moves.length} transactions were read, so the first use is unknown.`);
    else if (!reconciled) notes.push("The listed transactions do not add up to the reported balance.");
    // What was read decides first: the balance can be older than the history.
    const neverSpent = has("OUT") ? false : unspent ?? (complete ? true : null);
    const lastOutgoingAt = moves.find((m) => m.direction === "OUT")?.time ?? null;
    if (neverSpent !== true && !lastOutgoingAt) notes.push("The last spend was not found among them, so its date is unknown.");
    return {
      kind: "ACCOUNT", movements: moves, complete, reconciled, neverSpent, notes, lastOutgoingAt,
      firstActivityAt: complete ? moves.at(-1)?.time ?? null : null,
      lastIncomingAt: moves.find((m) => m.direction === "IN")?.time ?? null,
    };
  }
}

const refused = (e: unknown) => e instanceof ProviderRejected && (e.status === 400 || e.status === 404);

/**
 * Left without an address: pay-to-public-key outputs, because the explorer would report their address as empty,
 * and the outputs where MWEB keeps everyone's private coins (witness versions 8 and 9), which belong to no wallet.
 */
const ownerOf = (o: Output | null) => (o?.scriptpubkey_address && normalizeLitecoin(o.scriptpubkey_address)) || undefined;
