import type { Known, Reading, Transfer } from "./types";

/** Value in EUR at today's price, or null without a price. Used to rank, size and share, never as an accounting figure. */
export type Price = (asset: string, amount: string) => number | null;
export type Input = { root: string; opened: string[]; readings: Map<string, Reading>; known: Map<string, Known>; price: Price; minEur: number };
export const NEW_COINS = "new-coins";

export type Edge = { from: string; to: string; eur: number; priced: boolean; assets: { asset: string; amount: string }[]; count: number; first: number; last: number; shared: boolean; mixed: boolean };
export type Node = { id: string; level: number; opened: boolean; hiddenIn: number; hiddenOut: number };

export function pairs(transfers: Iterable<Transfer>, price: Price): Edge[] {
  const seen = new Set<string>();
  const map = new Map<string, { e: Edge; sums: Map<string, bigint> }>();
  for (const t of transfers) {
    // A transfer between two opened addresses was read twice, once from each side.
    const id = [t.tx, t.kind, t.n, t.from, t.to, t.asset].join("|");
    if (seen.has(id)) continue;
    seen.add(id);
    const from = t.from ?? NEW_COINS, key = `${from}|${t.to}`;
    let x = map.get(key);
    if (!x) map.set(key, (x = { e: { from, to: t.to, eur: 0, priced: true, assets: [], count: 0, first: t.at, last: t.at, shared: false, mixed: false }, sums: new Map() }));
    const v = price(t.asset, t.amount);
    if (v === null) x.e.priced = false; else x.e.eur += v;
    x.sums.set(t.asset, (x.sums.get(t.asset) ?? 0n) + BigInt(t.amount));
    x.e.count++;
    x.e.first = Math.min(x.e.first, t.at);
    x.e.last = Math.max(x.e.last, t.at);
    x.e.shared ||= !!t.shared;
    x.e.mixed ||= !!t.mixed;
  }
  return [...map.values()].map(({ e, sums }) => ({ ...e, assets: [...sums].map(([asset, v]) => ({ asset, amount: v.toString() })) })).sort((a, b) => b.eur - a.eur || b.count - a.count);
}

const SIDE = 8;
/** The drawing: payers on the left, receivers on the right, the largest of each opened address. The rest is counted, never dropped in silence. */
export function draw({ root, opened, readings, known, price, minEur }: Input): { nodes: Node[]; edges: Edge[] } {
  const all = pairs([...readings].filter(([a]) => opened.includes(a)).flatMap(([, r]) => r.transfers), price);
  const isOpen = new Set([root, ...opened]);
  const nodes = new Map<string, Node>([[root, { id: root, level: 0, opened: true, hiddenIn: 0, hiddenOut: 0 }]]);
  const waiting = [...isOpen];
  const always = (a: string) => isOpen.has(a) || known.get(a)?.kind === "SANCTIONED";
  while (waiting.length) {
    // An address opened from another one is placed once that one is in the drawing.
    const i = waiting.findIndex((a) => nodes.has(a));
    const id = waiting.splice(i < 0 ? 0 : i, 1)[0];
    if (!nodes.has(id)) nodes.set(id, { id, level: 0, opened: true, hiddenIn: 0, hiddenOut: 0 });
    const me = nodes.get(id)!;
    for (const [side, far] of [["to", "from"], ["from", "to"]] as const) {
      const list = all.filter((e) => e[side] === id);
      const shown = list.filter((e) => always(e[far]) || nodes.has(e[far]) || !e.priced || e.eur >= minEur);
      const take = new Set([...shown.filter((e) => always(e[far]) || nodes.has(e[far])), ...shown.slice(0, SIDE)]);
      for (const e of take) if (!nodes.has(e[far])) nodes.set(e[far], { id: e[far], level: me.level + (far === "from" ? -1 : 1), opened: isOpen.has(e[far]), hiddenIn: 0, hiddenOut: 0 });
      me[far === "from" ? "hiddenIn" : "hiddenOut"] = list.length - take.size;
    }
  }
  return { nodes: [...nodes.values()], edges: all.filter((e) => nodes.has(e.from) && nodes.has(e.to)) };
}

export type Reason = "MINED" | "KNOWN" | "CONTRACT" | "SANCTIONED" | "BUSY" | "MIXED" | "NOT_OPENED" | "NOT_READ" | "NO_RECEIPTS" | "CIRCULAR";
export type Origin = { address: string; reason: Reason; share: number; path: string[] };
const STOPS = ["SANCTIONED", "EXCHANGE", "MIXER", "BRIDGE"];

/**
 * Where the money came from. Every step back divides the share of an address among those who had paid it before that moment,
 * in proportion to the amounts. Coins have no serial number, so this is a convention (the "haircut" of forensic accounting), not a fact.
 */
export function origins({ root, opened, readings, known, price }: Pick<Input, "root" | "opened" | "readings" | "known" | "price">): Origin[] {
  const found = new Map<string, Origin & { best: number }>();
  const isOpen = new Set([root, ...opened]);
  const contracts = new Set([...readings.values()].flatMap((r) => r.contracts ?? []));
  const end = (address: string, reason: Reason, share: number, path: string[]) => {
    const key = `${address}|${reason}`, o = found.get(key);
    if (!o) found.set(key, { address, reason, share, path, best: share });
    else { o.share += share; if (share > o.best) { o.best = share; o.path = path; } }
  };
  let steps = 0;
  const walk = (address: string, before: number, share: number, path: string[]): void => {
    const here = [...path, address];
    if (path.length) {
      const kind = known.get(address)?.kind;
      if (path.includes(address)) return end(address, "CIRCULAR", share, here);
      if (kind && STOPS.includes(kind)) return end(address, kind === "SANCTIONED" ? "SANCTIONED" : "KNOWN", share, here);
    }
    if (!isOpen.has(address)) return end(address, contracts.has(address) ? "CONTRACT" : "NOT_OPENED", share, here);
    const r = readings.get(address);
    if (!r) return end(address, "NOT_READ", share, here);
    if (path.length && r.busy) return end(address, "BUSY", share, here);
    const ins = r.transfers.filter((t) => t.to === address && t.at <= before);
    const worth = (t: Transfer) => price(t.asset, t.amount) ?? 0;
    const total = ins.reduce((s, t) => s + worth(t), 0);
    if (!total) return end(address, "NO_RECEIPTS", share, here);
    const by = new Map<string, { from: string | null; v: number; last: number; mixed: boolean }>();
    for (const t of ins) {
      const key = `${t.from}|${!!t.mixed}`, x = by.get(key) ?? { from: t.from, v: 0, last: 0, mixed: !!t.mixed };
      x.v += worth(t);
      x.last = Math.max(x.last, t.at);
      by.set(key, x);
    }
    for (const x of by.values()) {
      const part = (share * x.v) / total;
      // Tiny shares are not worth walking, and a limit keeps a tangled graph from taking forever.
      if (x.from === null) end(NEW_COINS, "MINED", part, [...here, NEW_COINS]);
      else if (x.mixed) end(x.from, "MIXED", part, [...here, x.from]);
      else if (part < 0.0005 || ++steps > 5000) end(x.from, contracts.has(x.from) ? "CONTRACT" : "NOT_OPENED", part, [...here, x.from]);
      else walk(x.from, x.last, part, here);
    }
  };
  walk(root, Infinity, 1, []);
  return [...found.values()].map(({ address, reason, share, path }) => ({ address, reason, share, path })).sort((a, b) => b.share - a.share);
}

/** The next addresses to open when a trail is followed: the largest payers or receivers, only through transfers that fit in time. */
export function nextSteps(r: Reading, address: string, o: { direction: "BACK" | "FORWARD"; limit: number; width: number; price: Price; known: Map<string, Known> }) {
  const back = o.direction === "BACK";
  const fit = r.transfers.filter((t) => !t.mixed && t.from !== null && (back ? t.to === address && t.at <= o.limit : t.from === address && t.at >= o.limit));
  const by = new Map<string, { v: number; n: number; at: number }>();
  for (const t of fit) {
    const a = (back ? t.from : t.to)!, x = by.get(a);
    const v = o.price(t.asset, t.amount) ?? 0;
    by.set(a, x ? { v: x.v + v, n: x.n + 1, at: back ? Math.max(x.at, t.at) : Math.min(x.at, t.at) } : { v, n: 1, at: t.at });
  }
  // Services and contracts are an end of the trail: what they do with other people's coins says nothing about these.
  const contracts = new Set(r.contracts ?? []);
  return [...by].filter(([a]) => !contracts.has(a) && !STOPS.includes(o.known.get(a)?.kind ?? "")).sort((a, b) => b[1].v - a[1].v || b[1].n - a[1].n).slice(0, o.width).map(([a, x]) => ({ address: a, limit: x.at }));
}
