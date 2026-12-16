import type { Reading, Transfer } from "./types";

const PAGE = 1000;
/** The source answers one transaction at a time, slowly. These many are read from each end of the list. */
const EACH_END = 12;
type Listed = { signature: string; blockTime: number | null; err: unknown };
type Instruction = { program?: string; parsed?: { type?: string; info?: Record<string, unknown> } };
type Tx = { blockTime: number | null; meta: { err: unknown; innerInstructions?: { instructions: Instruction[] }[] | null } | null; transaction: { message: { instructions: Instruction[] } } } | null;
const MOVES = ["transfer", "transferWithSeed", "createAccount", "createAccountWithSeed"];

/** SOL transfers written as instructions of the system program. */
export async function readSolana(rpc: <T>(method: string, params: unknown[]) => Promise<T>, address: string): Promise<Reading> {
  const all = await rpc<Listed[]>("getSignaturesForAddress", [address, { limit: PAGE, commitment: "finalized" }]);
  const listed = all.filter((x) => !x.err);
  const busy = all.length >= PAGE;
  const chosen = listed.length <= 2 * EACH_END ? listed : busy ? listed.slice(0, 2 * EACH_END) : [...listed.slice(0, EACH_END), ...listed.slice(-EACH_END)];
  const transfers: Transfer[] = [];
  let missing = 0;
  for (const s of chosen) {
    const t = await rpc<Tx>("getTransaction", [s.signature, { commitment: "finalized", encoding: "jsonParsed", maxSupportedTransactionVersion: 255 }]);
    const time = t?.blockTime ?? s.blockTime;
    if (!t?.meta || time === null) { missing++; continue; }
    [...t.transaction.message.instructions, ...(t.meta.innerInstructions ?? []).flatMap((x) => x.instructions)].forEach((ix, n) => {
      const i = ix.parsed?.info;
      if (ix.program !== "system" || !i || !MOVES.includes(ix.parsed!.type ?? "")) return;
      const from = String(i.source), to = String(i.destination ?? i.newAccount), amount = String(i.lamports);
      if (from !== to && (from === address || to === address) && amount !== "0") transfers.push({ tx: s.signature, n, at: time * 1000, from, to, asset: "", amount, kind: "NATIVE" });
    });
  }
  const complete = !busy && !missing && chosen.length === listed.length;
  const notes: string[] = [];
  if (busy) notes.push(`This address has more than ${PAGE} transactions. Only the latest ${chosen.length} were read, so its first receipts are not here.`);
  else if (chosen.length < listed.length) notes.push(`Only the first and the latest ${EACH_END} of ${listed.length} transactions were read. Movements in between are missing.`);
  if (missing) notes.push(`${missing} transactions could not be read at the source.`);
  notes.push("Only SOL is followed on Solana. Token movements are not included.");
  return { transfers: transfers.sort((a, b) => b.at - a.at), together: [], txsRead: chosen.length, txsTotal: busy ? null : listed.length, complete, fromStart: !busy && !missing, busy, notes };
}
