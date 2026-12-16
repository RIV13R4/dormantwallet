import { normalizeEvm } from "../domain/address";
import type { Reading, Transfer } from "./types";

const PAGE = 50, LATEST = 8, OLDEST = 3;
type Party = { hash: string; is_contract?: boolean; proxy_type?: string | null } | null;
type Row = {
  hash?: string; transaction_hash?: string; timestamp: string; from: Party; to: Party; created_contract?: Party; value?: string; status?: string; success?: boolean; index?: number; log_index?: number;
  token?: { address_hash?: string; address?: string } | null; total?: { value?: string } | null;
};
type Answer = { items?: Row[]; next_page_params?: Record<string, string | number | null> | null; message?: string };

/** Ethereum through a Blockscout server: the latest 400 records of each kind, and the first 150 transactions when there are more. */
export async function readEvm(get: <T>(path: string) => Promise<T>, address: string, tokens: Set<string>): Promise<Reading> {
  const read = async (list: string, query: Record<string, string>, pages: number) => {
    const rows: Row[] = [];
    let next: Answer["next_page_params"] = {};
    for (let i = 0; i < pages && next; i++) {
      const all = Object.entries({ ...query, ...next }).filter(([, v]) => v !== null).map(([k, v]): [string, string] => [k, String(v)]);
      const r: Answer = await get<Answer>(`/addresses/${address}/${list}${all.length ? `?${new URLSearchParams(all)}` : ""}`);
      if (!Array.isArray(r.items)) throw new Error(`The explorer answered "${String(r.message ?? "nothing useful").slice(0, 100)}"`);
      rows.push(...r.items);
      next = r.next_page_params;
    }
    return { rows, more: !!next };
  };
  const transfers = new Map<string, Transfer>();
  const txs = new Set<string>(), contracts = new Set<string>();
  let zero = 0, unlisted = 0;
  const take = (rows: Row[], kind: Transfer["kind"]) => {
    for (const r of rows) {
      const tx = (r.hash ?? r.transaction_hash)!;
      if (kind === "NATIVE") txs.add(tx);
      if (r.status === "error" || r.success === false) continue;
      const asset = kind === "TOKEN" ? (r.token?.address_hash ?? r.token?.address ?? "").toLowerCase() : "";
      if (kind === "TOKEN" && !tokens.has(asset)) { unlisted++; continue; }
      const amount = (kind === "TOKEN" ? r.total?.value : r.value) ?? "0";
      const target = r.to ?? r.created_contract, from = normalizeEvm(r.from?.hash ?? ""), to = normalizeEvm(target?.hash ?? "");
      if (!from || !to || from === to) continue;
      // An ordinary account can carry delegated code since 2025. It still belongs to one key.
      for (const [a, p] of [[from, r.from], [to, target]] as const) if (p?.is_contract && p.proxy_type !== "eip7702" && a !== address) contracts.add(a);
      if (BigInt(amount) === 0n) { if (asset) zero++; continue; }
      const n = kind === "TOKEN" ? r.log_index ?? 0 : kind === "INTERNAL" ? r.index ?? 0 : 0;
      transfers.set([tx, kind, n, from, to, asset].join("|"), { tx, n, at: Date.parse(r.timestamp), from, to, asset, amount, kind });
    }
  };
  const native = await read("transactions", {}, LATEST);
  take(native.rows, "NATIVE");
  let gap = false;
  if (native.more) {
    const seen = new Set(txs), first = await read("transactions", { sort: "block_number", order: "asc" }, OLDEST);
    take(first.rows, "NATIVE");
    gap = !first.rows.some((r) => seen.has(r.hash!));
  }
  const inner = await read("internal-transactions", {}, LATEST), token = await read("token-transfers", { type: "ERC-20" }, LATEST);
  take(inner.rows, "INTERNAL");
  take(token.rows, "TOKEN");
  const notes: string[] = [];
  if (gap) notes.push(`Only the latest ${LATEST * PAGE} and the first ${OLDEST * PAGE} transactions were read. Those in between are missing.`);
  if (inner.more) notes.push(`Only the latest ${LATEST * PAGE} transfers made by contracts were read.`);
  if (token.more) notes.push(`Only the latest ${LATEST * PAGE} token transfers were read.`);
  if (unlisted) notes.push(`${unlisted} transfers of tokens outside the checked list were left out: anyone can send worthless tokens to any address.`);
  if (zero) notes.push(`${zero} token transfers of zero were left out. They are often used to plant a look-alike address in a history.`);
  notes.push("Coins from the genesis sale, block rewards and staking withdrawals are not in these lists.");
  const all = !inner.more && !token.more;
  return {
    transfers: [...transfers.values()].sort((a, b) => b.at - a.at), together: [], contracts: [...contracts],
    txsRead: txs.size, txsTotal: gap ? null : txs.size, complete: !gap && all, fromStart: all, busy: gap, notes,
  };
}
