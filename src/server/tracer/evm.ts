import { normalizeEvm } from "../domain/address";
import type { Reading, Transfer } from "./types";

const SIZE = 200;
type Row = { hash?: string; transactionHash?: string; timeStamp: string; from: string; to: string; value: string; isError?: string; contractAddress?: string; index?: string; logIndex?: string };
type Answer = { status?: string; message?: string; result: Row[] | string | null };
type List = "txlist" | "txlistinternal" | "tokentx";

/** Ethereum through the account lists of a Blockscout server: the oldest and the latest 200 of each kind. */
export async function readEvm(get: <T>(query: string) => Promise<T>, address: string, tokens: Set<string>): Promise<Reading> {
  const ask = async (action: List, sort: "asc" | "desc") => {
    const r = await get<Answer>(`?module=account&action=${action}&address=${address}&sort=${sort}&page=1&offset=${SIZE}`);
    if (Array.isArray(r.result)) return r.result;
    if (/^no .*found/i.test(r.message ?? "")) return [];
    throw new Error(`The explorer answered "${String(r.message).slice(0, 100)}"`);
  };
  const transfers = new Map<string, Transfer>();
  const txs = new Set<string>();
  let complete = true, busy = false, zero = 0, unlisted = 0;
  for (const action of ["txlist", "txlistinternal", "tokentx"] as const) {
    const rows = await ask(action, "asc");
    if (rows.length >= SIZE) {
      const latest = await ask(action, "desc");
      const id = (r: Row) => `${r.hash ?? r.transactionHash}|${r.index ?? r.logIndex ?? ""}`;
      const seen = new Set(rows.map(id));
      // Without any row in common there is a stretch between the two lists that was not read.
      if (!latest.some((r) => seen.has(id(r)))) { complete = false; if (action !== "tokentx") busy = true; }
      rows.push(...latest.filter((r) => !seen.has(id(r))));
    }
    for (const r of rows) {
      const tx = (r.hash ?? r.transactionHash)!;
      if (action === "txlist") txs.add(tx);
      if (r.isError === "1") continue;
      const asset = action === "tokentx" ? r.contractAddress!.toLowerCase() : "";
      if (asset && !tokens.has(asset)) { unlisted++; continue; }
      const from = normalizeEvm(r.from), to = normalizeEvm(r.to || r.contractAddress || "");
      if (!from || !to || from === to) continue;
      if (BigInt(r.value) === 0n) { if (asset) zero++; continue; }
      const n = Number(r.logIndex ?? r.index ?? 0), kind = asset ? "TOKEN" : action === "txlist" ? "NATIVE" : "INTERNAL";
      transfers.set([tx, kind, n, from, to, asset].join("|"), { tx, n, at: Number(r.timeStamp) * 1000, from, to, asset, amount: r.value, kind });
    }
  }
  const notes: string[] = [];
  if (!complete) notes.push(`Only the first and the latest ${SIZE} records of each kind were read. Movements in between are missing.`);
  if (unlisted) notes.push(`${unlisted} transfers of tokens outside the checked list were left out: anyone can send worthless tokens to any address.`);
  if (zero) notes.push(`${zero} token transfers of zero were left out. They are often used to plant a look-alike address in a history.`);
  notes.push("Coins from the genesis sale, block rewards and staking withdrawals are not in these lists.");
  return { transfers: [...transfers.values()].sort((a, b) => b.at - a.at), together: [], txsRead: txs.size, txsTotal: complete ? txs.size : null, complete, fromStart: true, busy, notes };
}
