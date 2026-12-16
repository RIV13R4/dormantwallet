import type { EsploraTx, Output } from "../adapters/bitcoin";
import { p2pkAddress } from "../domain/address";
import type { Reading, Transfer } from "./types";

const PAGE = 25;
const MAX_PAGES = 40;
/** Largest counterparties kept of one transaction, on each side. Batch payments can have thousands. */
const PER_TX = 60;

type Tx = Omit<EsploraTx, "vin"> & { vin: { is_coinbase?: boolean; prevout: Output | null }[] };
const ownerOf = (o: Output | null) => o?.scriptpubkey_address ?? (o?.scriptpubkey_type === "p2pk" && o.scriptpubkey ? p2pkAddress(o.scriptpubkey) : undefined);
const sums = (list: (Output | null)[]) => {
  const m = new Map<string, bigint>();
  for (const o of list) { const a = ownerOf(o); if (a) m.set(a, (m.get(a) ?? 0n) + BigInt(o!.value)); }
  return m;
};

/** Five senders or more and five equal payments or more. Some batch payments share this shape, so it is a hint and not a proof. */
export function coinJoinShape(t: Tx) {
  if (sums(t.vin.map((i) => i.prevout)).size < 5) return false;
  const equal = new Map<number, number>();
  for (const o of t.vout) if (o.value > 0) equal.set(o.value, (equal.get(o.value) ?? 0) + 1);
  return Math.max(0, ...equal.values()) >= 5;
}

/**
 * Who paid whom is not written in these chains: a transaction joins all inputs and then pays all outputs.
 * Each output is divided among the senders in proportion to what they put in. What returns to a sender is change, not a payment.
 * The rule only looks at the transaction, so a transfer is the same whichever of its two addresses was read.
 */
export function utxoTransfers(t: Tx, address: string): { list: Transfer[]; together: string[]; omitted: number } {
  const ins = sums(t.vin.map((i) => i.prevout)), outs = sums(t.vout);
  const total = t.vin.reduce((s, i) => s + BigInt(i.prevout?.value ?? 0), 0n);
  const mixed = coinJoinShape(t);
  const base = { tx: t.txid, n: 0, at: t.status.block_time! * 1000, asset: "", kind: "NATIVE" as const, ...(mixed && { mixed }) };
  const list: Transfer[] = [];
  const mine = ins.get(address), got = outs.get(address);
  if (t.vin.some((i) => i.is_coinbase)) return { list: got ? [{ ...base, from: null, to: address, amount: got.toString() }] : [], together: [], omitted: 0 };
  if (total === 0n) return { list: [], together: [], omitted: 0 };
  const shared = ins.size > 1 && { shared: true };
  const largest = (m: Map<string, bigint>) => [...m].sort((a, b) => (a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0)).slice(0, PER_TX);
  let omitted = 0;
  if (mine !== undefined) {
    const paid = new Map([...outs].filter(([a]) => !ins.has(a)));
    omitted = Math.max(0, paid.size - PER_TX);
    for (const [to, v] of largest(paid)) list.push({ ...base, from: address, to, amount: ((v * mine) / total).toString(), ...shared });
  } else if (got !== undefined) {
    omitted = Math.max(0, ins.size - PER_TX);
    for (const [from, v] of largest(ins)) list.push({ ...base, from, to: address, amount: ((got * v) / total).toString(), ...shared });
  }
  return { list: list.filter((x) => x.amount !== "0"), together: mine !== undefined && !mixed ? [...ins.keys()].filter((a) => a !== address).slice(0, PER_TX) : [], omitted };
}

type Stats = { tx_count: number };
/** Bitcoin and Litecoin: any Esplora server. They list newest first only, so the first receipts need the whole list. */
export async function readUtxo(get: <T>(path: string) => Promise<T>, address: string): Promise<Reading> {
  const total = (await get<{ chain_stats: Stats }>(`/address/${address}`)).chain_stats.tx_count;
  const busy = total > PAGE * MAX_PAGES;
  const txs: Tx[] = [];
  for (let page = 0, after = ""; page < (busy ? 2 : MAX_PAGES); page++) {
    const part = total ? await get<Tx[]>(`/address/${address}/txs/chain${after}`) : [];
    txs.push(...part);
    if (part.length < PAGE) break;
    after = `/${part[part.length - 1].txid}`;
  }
  const transfers: Transfer[] = [];
  const together = new Map<string, number>();
  let omitted = 0;
  for (const t of txs) {
    const r = utxoTransfers(t, address);
    transfers.push(...r.list);
    omitted += r.omitted;
    for (const a of r.together) together.set(a, (together.get(a) ?? 0) + 1);
  }
  const complete = txs.length >= total;
  const notes: string[] = [];
  if (busy) notes.push(`This address has ${total} transactions. Only the latest ${txs.length} were read, so its first receipts are not here.`);
  if (omitted) notes.push(`${omitted} small counterparties of very large transactions were left out.`);
  return {
    transfers: transfers.sort((a, b) => b.at - a.at), txsRead: txs.length, txsTotal: total, complete, fromStart: complete, busy, notes,
    together: [...together].map(([a, n]) => ({ address: a, txs: n })).sort((a, b) => b.txs - a.txs).slice(0, 200),
  };
}
