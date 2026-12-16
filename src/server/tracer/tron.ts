import { sun } from "../adapters/tron";
import { normalizeTron } from "../domain/address-tron";
import type { Reading, Transfer } from "./types";

const SIZE = 200;
type Page<T> = { data?: T[]; success?: boolean; error?: string };
type Tx = { txID: string; block_timestamp: number; ret?: { contractRet?: string }[]; raw_data_hex?: string; raw_data?: { contract: { type: string; parameter: { value: { owner_address?: string; to_address?: string; amount?: number } } }[] } };
type Token = { transaction_id: string; block_timestamp: number; from: string; to: string; value: string; type: string; token_info?: { address?: string } };

/** TRON through TronGrid: the oldest and the latest 200 transactions, and the same for tokens. */
export async function readTron(get: <T>(path: string) => Promise<T>, address: string, tokens: Set<string>): Promise<Reading> {
  let complete = true, busy = false, unlisted = 0, zero = 0;
  const both = async <T>(path: string, id: (x: T) => string, main: boolean) => {
    const ask = async (order: string) => {
      const r = await get<Page<T>>(`/v1/accounts/${address}/${path}?limit=${SIZE}&only_confirmed=true&order_by=block_timestamp,${order}`);
      if (!r.data) throw new Error(`TronGrid: ${String(r.error ?? "unexpected answer").slice(0, 100)}`);
      return r.data;
    };
    const rows = await ask("asc");
    if (rows.length < SIZE) return rows;
    const latest = await ask("desc"), seen = new Set(rows.map(id));
    if (!latest.some((x) => seen.has(id(x)))) { complete = false; if (main) busy = true; }
    return [...rows, ...latest.filter((x) => !seen.has(id(x)))];
  };
  const txs = await both<Tx>("transactions", (x) => x.txID, true);
  const moves = await both<Token>("transactions/trc20", (x) => [x.transaction_id, x.from, x.to, x.value, x.token_info?.address].join("|"), false);
  const transfers: Transfer[] = [];
  const count = new Map<string, number>();
  const add = (t: Omit<Transfer, "n">) => {
    const key = [t.tx, t.from, t.to, t.asset].join("|"), n = count.get(key) ?? 0;
    count.set(key, n + 1);
    transfers.push({ ...t, n });
  };
  for (const t of txs) {
    const c = t.raw_data?.contract[0];
    if (c?.type !== "TransferContract" || (t.ret?.[0]?.contractRet ?? "SUCCESS") !== "SUCCESS") continue;
    const v = c.parameter.value, from = normalizeTron(v.owner_address ?? ""), to = normalizeTron(v.to_address ?? ""), amount = sun(v.amount, t.raw_data_hex);
    if (from && to && from !== to && amount) add({ tx: t.txID, at: t.block_timestamp, from, to, asset: "", amount: amount.toString(), kind: "NATIVE" });
  }
  for (const t of moves) {
    if (t.type !== "Transfer" || t.from === t.to) continue;
    const asset = t.token_info?.address ?? "";
    if (!tokens.has(asset)) { unlisted++; continue; }
    if (BigInt(t.value) === 0n) { zero++; continue; }
    add({ tx: t.transaction_id, at: t.block_timestamp, from: t.from, to: t.to, asset, amount: t.value, kind: "TOKEN" });
  }
  const notes: string[] = [];
  if (!complete) notes.push(`Only the first and the latest ${SIZE} records of each kind were read. Movements in between are missing.`);
  if (unlisted) notes.push(`${unlisted} transfers of tokens outside the checked list were left out.`);
  if (zero) notes.push(`${zero} token transfers of zero were left out. They are often used to plant a look-alike address in a history.`);
  notes.push("TRX sent from inside contracts is not in these lists.");
  return { transfers: transfers.sort((a, b) => b.at - a.at), together: [], txsRead: txs.length, txsTotal: complete ? txs.length : null, complete, fromStart: true, busy, notes };
}
