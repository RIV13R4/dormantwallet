import type { Reading, Transfer } from "./types";

export type Observation = { key: string; title: string; text: string; txs: string[] };
const DAY = 86_400_000, YEAR = 365.25 * DAY;
const uniq = (xs: string[]) => [...new Set(xs)];
const date = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Largest number of different counterparties inside 24 hours. */
function burst(list: Transfer[], who: (t: Transfer) => string | null) {
  const s = [...list].sort((a, b) => a.at - b.at);
  const count = new Map<string | null, number>();
  let best = 0, at = 0;
  for (let i = 0, j = 0; i < s.length; i++) {
    count.set(who(s[i]), (count.get(who(s[i])) ?? 0) + 1);
    for (; s[i].at - s[j].at > DAY; j++) { const k = who(s[j]), n = count.get(k)! - 1; if (n) count.set(k, n); else count.delete(k); }
    if (count.size > best) { best = count.size; at = s[i].at; }
  }
  return { best, at };
}

/**
 * Patterns that investigators look for, stated as what the transfers show. Each has ordinary explanations too,
 * so none is a verdict, and they are never added up into a score.
 */
export function observe(address: string, r: Reading): Observation[] {
  const out: Observation[] = [];
  const add = (key: string, title: string, text: string, txs: string[] = []) => out.push({ key, title, text, txs: uniq(txs).slice(0, 5) });
  const ins = r.transfers.filter((t) => t.to === address), outs = r.transfers.filter((t) => t.from === address);

  if (r.busy) add("BUSY", "Very busy address", "It has more transactions than can be followed. Exchanges, services and contracts look like this. Coins of many people mix there, so the trail is not continued through it.");
  const mined = ins.filter((t) => t.from === null);
  if (mined.length) add("MINED", "Received newly mined coins", `${mined.length} of the receipts read are block rewards, which have no earlier owner.`, mined.map((t) => t.tx));
  const mixed = uniq(r.transfers.filter((t) => t.mixed).map((t) => t.tx));
  if (mixed.length) add("COINJOIN", "Transactions shaped like a CoinJoin", `${mixed.length} transactions have at least five senders and five equal payments. Some are privacy tools, others are ordinary batch payments. Who paid whom cannot be known from them.`, mixed);

  // Only the assets that leave the address say something about how long they stayed.
  for (const asset of uniq(outs.map((t) => t.asset))) {
    const i = ins.filter((t) => t.asset === asset), o = outs.filter((t) => t.asset === asset);
    const total = i.reduce((s, t) => s + BigInt(t.amount), 0n);
    if (!i.length || !total) continue;
    // Each payment out is used once, against the oldest receipt of the day before it.
    const left = o.map((t) => ({ t, v: BigInt(t.amount) })).sort((a, b) => a.t.at - b.t.at);
    let passed = 0n;
    const txs: string[] = [];
    for (const x of [...i].sort((a, b) => a.at - b.at)) {
      let need = BigInt(x.amount);
      for (const y of left) if (y.v && need && y.t.at >= x.at && y.t.at - x.at <= DAY) { const v = y.v < need ? y.v : need; y.v -= v; need -= v; passed += v; txs.push(y.t.tx); }
    }
    const percent = Number((passed * 100n) / total);
    if (percent >= 80) { add("PASS", "Money passes through", `${percent}% of what it received${asset ? " in one token" : ""}, in the transfers read, left again within 24 hours.`, txs); break; }
  }
  const paid = burst(outs, (t) => t.to), got = burst(ins, (t) => t.from);
  if (paid.best >= 20) add("FAN_OUT", "Paid many addresses at once", `${paid.best} different addresses within 24 hours, around ${date(paid.at)}. Payrolls, exchanges and airdrops do this too.`);
  if (got.best >= 20) add("FAN_IN", "Collected from many addresses at once", `${got.best} different addresses within 24 hours, around ${date(got.at)}. Shops, donations and exchanges do this too.`);

  // With a stretch missing, a silence may only be the part that was not read.
  if (r.complete) {
    const s = [...r.transfers].sort((a, b) => a.at - b.at);
    let gap = { ms: 0, i: 0 };
    for (let i = 1; i < s.length; i++) if (s[i].from === address && s[i].at - s[i - 1].at > gap.ms) gap = { ms: s[i].at - s[i - 1].at, i };
    if (gap.ms >= 3 * YEAR) add("WOKE", "Spent after years of silence", `${(gap.ms / YEAR).toFixed(1)} years without any transfer, until ${date(s[gap.i].at)}.`, [s[gap.i].tx]);
  }
  if (r.together.length) add("TOGETHER", "Signs together with other addresses", `It shared the inputs of a transaction with ${r.together.length}${r.together.length >= 200 ? " or more" : ""} addresses. They often belong to the same person or service, but not always: some privacy tools join strangers.`);
  return out;
}
