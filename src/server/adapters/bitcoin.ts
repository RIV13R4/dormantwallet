import { ProviderRejected, ProviderUnavailable, type HttpClient } from "../providers/client";
import { normalizeBitcoin, p2pkAddress } from "../domain/address";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock } from "./types";

type BciTx = {
  hash: string; time: number; block_height: number | null; result?: number;
  inputs: { prev_out?: { addr?: string; value: number } | null }[];
  out: { addr?: string; value: number }[];
};
type BciBlock = { hash: string; height: number; time: number; main_chain: boolean; tx: BciTx[] };
type Head = { id: string; height: number; timestamp: number; tx_count: number };
type Output = { scriptpubkey_address?: string; scriptpubkey_type?: string; scriptpubkey?: string; value: number };
type EsploraTx = {
  txid: string; status: { confirmed: boolean; block_height?: number; block_time?: number };
  vin: { prevout: Output | null }[];
  vout: Output[];
};

const BCI = "https://blockchain.info";
const PAGE = 25;
const MAX_PAGES = 6;

export class BitcoinAdapter implements ChainAdapter {
  readonly key = "bitcoin";
  readonly confirmations = 2;
  readonly blockBatch = 1;
  readonly balanceBatch = 200;
  readonly historyBatch = 6;
  readonly firstStep = 1024;
  readonly blocksPerYear = 52_560;

  /** `explorers` are interchangeable Esplora instances: [client, base URL]. */
  constructor(private readonly bci: HttpClient, private readonly explorers: [HttpClient, string][]) {}

  normalize(address: string) { return normalizeBitcoin(address); }

  private turn = 0;
  private async esplora<T>(path: string): Promise<T> {
    let last: unknown;
    const start = this.turn++;
    for (let i = 0; i < this.explorers.length; i++) {
      const [client, base] = this.explorers[(start + i) % this.explorers.length];
      if (!(await client.available())) continue;
      try { return await client.get<T>(base + path); } catch (e) { last = e; }
    }
    throw last ?? new ProviderUnavailable("No Bitcoin explorer is available right now");
  }

  async tip() { return this.esplora<number>("/blocks/tip/height"); }

  async blocks(heights: number[]) {
    const out: ScannedBlock[] = [];
    for (const h of heights) {
      // Small blocks cost the explorers a few requests; big ones come in one piece from Blockchain.com, which throttles.
      const head = await this.esploraHead(h).catch(() => null);
      const limit = (await this.bci.available()) ? 100 : 1000;
      out.push(head && head.tx_count <= limit ? await this.esploraBlock(head) : await this.bciBlock(h));
    }
    return out;
  }

  private async bciBlock(height: number): Promise<ScannedBlock> {
    const { blocks } = await this.bci.get<{ blocks: BciBlock[] }>(`${BCI}/block-height/${height}?format=json`);
    const b = blocks.find((x) => x.main_chain);
    if (!b) throw new Error(`Block ${height} not found on the main chain`);
    return collect(height, b.hash, b.time, this.bci.key, b.tx.map((t) => ({
      id: t.hash, ins: t.inputs.map((i) => i.prev_out?.addr), outs: t.out.map((o) => o.addr),
    })));
  }

  private async esploraHead(height: number): Promise<Head> {
    const b = (await this.esplora<Head[]>(`/blocks/${height}`)).find((x) => x.height === height);
    if (!b) throw new Error(`Block ${height} not found`);
    return b;
  }

  private async esploraBlock(b: Head): Promise<ScannedBlock> {
    const txs: EsploraTx[] = [];
    for (let i = 0; i < b.tx_count; i += PAGE) txs.push(...(await this.esplora<EsploraTx[]>(`/block/${b.id}/txs/${i}`)));
    if (txs.length !== b.tx_count) throw new Error(`Block ${b.height}: ${txs.length} of ${b.tx_count} transactions received`);
    return collect(b.height, b.id, b.timestamp, "esplora", txs.map((t) => ({
      id: t.txid, ins: t.vin.map((i) => ownerOf(i.prevout)), outs: t.vout.map(ownerOf),
    })));
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    const result = new Map<string, BalanceReading>();
    if (!addresses.length) return result;
    try {
      const r = await this.bci.get<Record<string, { final_balance: number; n_tx: number; total_received: number }>>(`${BCI}/balance?active=${addresses.join("|")}`);
      for (const a of addresses) {
        const x = r[a];
        if (x) result.set(a, { balance: BigInt(x.final_balance), totalReceived: BigInt(x.total_received), txCount: x.n_tx });
      }
      return result;
    } catch (e) {
      // One address the source does not understand fails the whole batch: split to isolate it.
      if (!(e instanceof ProviderRejected)) throw e;
      if (addresses.length === 1) return result;
      const half = addresses.length >> 1;
      return new Map([...(await this.balances(addresses.slice(0, half))), ...(await this.balances(addresses.slice(half)))]);
    }
  }

  async history(address: string, current: BalanceReading): Promise<HistoryReading> {
    const neverSpent = current.totalReceived === null ? null : current.totalReceived === current.balance;
    const expected = current.txCount;
    const notes: string[] = [];
    let moves: Movement[] = [];
    let complete = false;
    const done = () => moves.some((m) => m.direction === "IN") && (neverSpent === true || moves.some((m) => m.direction === "OUT"));

    for (let page = 0, after = ""; page < MAX_PAGES; page++) {
      const txs = await this.esplora<EsploraTx[]>(`/address/${address}/txs/chain${after}`);
      moves.push(...txs.map((t) => esploraMove(t, address)));
      if (txs.length < PAGE) { complete = true; break; }
      if (done()) break;
      after = `/${txs[txs.length - 1].txid}`;
    }
    if (complete && expected !== null && moves.length !== expected) {
      // Pay-to-public-key coins, or transactions too recent for one of the two sources.
      notes.push(`Explorers list ${moves.length} transactions and Blockchain.com ${expected}. The Blockchain.com history was used.`);
      moves = [];
      complete = false;
      for (let offset = 0; offset < 200; offset += 50) {
        // Not /rawaddr: that endpoint refuses nearly every request without a key.
        const r = await this.bci.get<{ addresses: { n_tx: number }[]; txs: BciTx[] }>(`${BCI}/multiaddr?active=${address}&n=50&offset=${offset}`);
        const listed = r.addresses[0].n_tx;
        moves.push(...r.txs.map((t) => ({
          hash: t.hash, height: t.block_height ?? null, time: new Date(t.time * 1000), amount: BigInt(t.result ?? 0),
          direction: t.inputs.some((i) => i.prev_out?.addr === address) ? "OUT" as const : "IN" as const,
        })));
        if (moves.length >= listed || !r.txs.length) { complete = moves.length >= listed; break; }
        if (done()) break;
      }
    }
    moves.sort((a, b) => b.time.getTime() - a.time.getTime());
    const reconciled = complete && moves.reduce((s, m) => s + m.amount, 0n) === current.balance;
    if (!complete) notes.push(`Only the latest ${moves.length} transactions were read.`);
    else if (!reconciled) notes.push("The listed transactions do not add up to the reported balance.");
    return {
      kind: "ACCOUNT", movements: moves, complete, reconciled, neverSpent, notes,
      firstActivityAt: complete ? moves.at(-1)?.time ?? null : null,
      lastIncomingAt: moves.find((m) => m.direction === "IN")?.time ?? null,
      lastOutgoingAt: moves.find((m) => m.direction === "OUT")?.time ?? null,
    };
  }
}

/** Early miner rewards pay to a bare public key. Its address is the usual hash of that key. */
const ownerOf = (o: Output | null) => o?.scriptpubkey_address ?? (o?.scriptpubkey_type === "p2pk" && o.scriptpubkey ? p2pkAddress(o.scriptpubkey) : undefined);

function esploraMove(t: EsploraTx, address: string): Movement {
  const spent = t.vin.flatMap((i) => (i.prevout?.scriptpubkey_address === address ? [i.prevout] : []));
  const sum = (xs: { value: number }[]) => xs.reduce((s, x) => s + BigInt(x.value), 0n);
  return {
    hash: t.txid, height: t.status.block_height ?? null, time: new Date(t.status.block_time! * 1000),
    // Change returning to the same address is part of a spend, not an incoming payment.
    direction: spent.length ? "OUT" : "IN",
    amount: sum(t.vout.filter((o) => o.scriptpubkey_address === address)) - sum(spent),
  };
}

type RawTx = { id: string; ins: (string | undefined)[]; outs: (string | undefined)[] };
function collect(height: number, hash: string, time: number, source: string, txs: RawTx[]): ScannedBlock {
  const seen = new Map<string, string>();
  let unaddressed = 0;
  for (const t of txs) {
    for (const a of t.ins) if (a && !seen.has(a)) seen.set(a, t.id);
    for (const a of t.outs) { if (!a) unaddressed++; else if (!seen.has(a)) seen.set(a, t.id); }
  }
  return { height, hash, time: new Date(time * 1000), txCount: txs.length, unaddressed, source, participants: [...seen].map(([address, tx]) => ({ address, tx })) };
}
