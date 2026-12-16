import { db } from "../db";
import { networkInfo } from "../../networks";
import { formatUnits, valueOf } from "../domain/units";
import { latestPrice } from "../services/store";
import { draw, NEW_COINS, origins, pairs, type Edge, type Price } from "./graph";
import { knownFor, ofacState } from "./known";
import { observe, type Observation } from "./observe";
import type { Known, Reading } from "./types";

type Net = { id: number; key: string; symbol: string; decimals: number };

/** Today's prices, in EUR. */
export async function prices(net: Net | { id: number; key: string }): Promise<Price> {
  const info = networkInfo(net.key)!;
  const [native, tokens] = await Promise.all([latestPrice(net.id), db.token.findMany({ where: { networkId: net.id } })]);
  const of = new Map<string, [string, number]>(tokens.flatMap((t) => (t.priceEur ? [[t.contract, [t.priceEur.toFixed(), t.decimals]] as [string, [string, number]]] : [])));
  if (native) of.set("", [native.eur, info.decimals]);
  return (asset, amount) => { const p = of.get(asset); return p ? Number(valueOf(BigInt(amount), p[1], p[0])) : null; };
}

const assetText = (net: Net) => {
  const tokens = new Map(networkInfo(net.key)!.tokens.map((t) => [t.contract, t]));
  return (asset: string, amount: string, plain = false) => {
    const t = tokens.get(asset), s = `${formatUnits(BigInt(amount), t?.decimals ?? net.decimals, plain ? undefined : 6)}`;
    return plain ? { amount: s.replace(/,/g, ""), symbol: t?.symbol ?? net.symbol } : `${s === "0" ? "<0.000001" : s} ${t?.symbol ?? net.symbol}`;
  };
};

const traceId = (id: string) => (/^\d{1,9}$/.test(id) ? Number(id) : -1);
export const findTrace = (id: string) => db.trace.findUnique({ where: { id: traceId(id) }, include: { network: true } });
export const listTraces = () => db.trace.findMany({ orderBy: { updatedAt: "desc" }, take: 100, include: { network: { select: { key: true, name: true } } } });

async function load(id: string) {
  const trace = await findTrace(id);
  if (!trace) return null;
  const opened = [...new Set(trace.opened)];
  const rows = await db.traceReading.findMany({ where: { networkId: trace.networkId, address: { in: opened } } });
  const readings = new Map(rows.flatMap((r) => (r.data ? [[r.address, r.data as unknown as Reading] as const] : [])));
  const everyone = new Set([trace.address, ...opened]);
  for (const r of readings.values()) for (const t of r.transfers) { if (t.from) everyone.add(t.from); everyone.add(t.to); }
  const [known, price, ofac] = await Promise.all([knownFor(trace.network, [...everyone]), prices(trace.network), ofacState(trace.network)]);
  return { trace, opened, rows, readings, known, price, ofac, everyone };
}

export type EdgeView = Omit<Edge, "assets"> & { text: string };
const edgeView = (net: Net) => { const text = assetText(net); return ({ assets, ...e }: Edge): EdgeView => ({ ...e, text: assets.map((a) => text(a.asset, a.amount)).join(" + ") }); };

export async function viewTrace(id: string, minEur: number) {
  const x = await load(id);
  if (!x) return null;
  const { trace, opened, rows, readings, known, price, ofac } = x;
  const input = { root: trace.address, opened, readings, known, price, minEur };
  const { nodes, edges } = draw(input);
  const [wallets, seenHere] = await Promise.all([
    db.wallet.findMany({ where: { networkId: trace.networkId, address: { in: nodes.map((n) => n.id) } }, select: { id: true, address: true, spendClass: true } }),
    Promise.resolve(new Map(rows.map((r) => [r.address, r]))),
  ]);
  const wallet = new Map(wallets.map((w) => [w.address, w]));
  const info = (a: string): Known | null => known.get(a) ?? null;
  const findings: (Observation & { address: string; name: string | null })[] = [];
  // Sanctioned addresses are looked for in everything that was read, also in what the drawing leaves out.
  const listed = (a: string | null) => a !== null && known.get(a)?.kind === "SANCTIONED";
  for (const a of opened) {
    if (listed(a)) findings.push({ key: "SANCTIONED", address: a, name: info(a)!.name, title: "On the OFAC sanctions list", text: "This address is on the list published by the United States Treasury.", txs: [] });
    const touched = pairs((readings.get(a)?.transfers ?? []).filter((t) => listed(t.from === a ? t.to : t.from)), price);
    const others = [...new Set(touched.map((e) => (e.from === a ? e.to : e.from)))];
    if (others.length) findings.push({ key: "SANCTIONED", address: a, name: info(a)?.name ?? null, title: `Direct transfers with ${others.length} address${others.length === 1 ? "" : "es"} on the OFAC sanctions list`, txs: [],
      text: `${others.slice(0, 5).map((o) => (info(o)!.name.startsWith("On the OFAC") ? o : `${info(o)!.name} (${o})`)).join(", ")}${others.length > 5 ? ` and ${others.length - 5} more` : ""}. Being connected says nothing about who is behind an address.` });
  }
  for (const a of opened) { const r = readings.get(a); if (r) findings.push(...observe(a, r).map((o) => ({ ...o, address: a, name: info(a)?.name ?? null }))); }
  return {
    id: trace.id, address: trace.address, title: trace.title, notes: trace.notes, createdBy: trace.createdBy, createdAt: trace.createdAt, running: trace.running, error: trace.error,
    network: { key: trace.network.key, name: trace.network.name, symbol: trace.network.symbol, model: trace.network.model },
    opened: opened.length, ofac,
    nodes: nodes.map((n) => ({ ...n, known: info(n.id), wallet: wallet.has(n.id) ? { id: wallet.get(n.id)!.id.toString(), spendClass: wallet.get(n.id)!.spendClass as string } : null,
      state: !n.opened ? "CLOSED" : seenHere.get(n.id)?.data ? "READ" : seenHere.get(n.id)?.error ? "FAILED" : "READING", error: seenHere.get(n.id)?.error ?? null, busy: readings.get(n.id)?.busy ?? false })),
    edges: edges.map(edgeView(trace.network)),
    /** The first receipts of the wallet may be missing, so the shares are only of what was read. */
    partial: readings.has(trace.address) && !readings.get(trace.address)!.complete,
    origins: readings.has(trace.address) ? origins(input).map((o) => ({ ...o, known: info(o.address) })) : [],
    findings,
  };
}
export type TraceView = NonNullable<Awaited<ReturnType<typeof viewTrace>>>;

const ROWS = 500;
export async function viewAddress(id: string, address: string) {
  const x = await load(id);
  if (!x) return null;
  const { trace, readings, known, price, rows } = x, net = trace.network, text = assetText(net);
  const own = readings.get(address);
  // Of an address that was not opened, only its transfers with the opened ones are known.
  const transfers = own?.transfers ?? [...readings.values()].flatMap((r) => r.transfers).filter((t) => t.from === address || (address === NEW_COINS ? t.from === null : t.to === address));
  const list = pairs(transfers, price), view = edgeView(net);
  const side = (edges: Edge[], far: "from" | "to") => ({ total: edges.length, eur: edges.reduce((s, e) => s + e.eur, 0), items: edges.slice(0, ROWS).map((e) => ({ ...view(e), address: e[far], known: known.get(e[far]) ?? null })) });
  const { transfers: _all, ...about } = own ?? { transfers: [] };
  return {
    address, known: known.get(address) ?? null, readAt: rows.find((r) => r.address === address)?.readAt ?? null, about: own ? (about as Omit<Reading, "transfers">) : null,
    first: transfers.length ? Math.min(...transfers.map((t) => t.at)) : null, last: transfers.length ? Math.max(...transfers.map((t) => t.at)) : null,
    received: side(list.filter((e) => e.to === address), "from"), sent: side(list.filter((e) => e.from === address || (address === NEW_COINS && e.from === NEW_COINS)), "to"),
    observations: own ? observe(address, own) : [],
    transfers: { total: transfers.length, items: transfers.slice(0, ROWS).map((t) => ({ tx: t.tx, n: t.n, kind: t.kind, at: t.at, from: t.from ?? NEW_COINS, to: t.to, text: text(t.asset, t.amount) as string, eur: price(t.asset, t.amount), shared: !!t.shared, mixed: !!t.mixed })) },
  };
}
export type AddressView = NonNullable<Awaited<ReturnType<typeof viewAddress>>>;

/** Every transfer read in the investigation, once, for a spreadsheet. */
export async function traceRows(id: string) {
  const x = await load(id);
  if (!x) return null;
  const text = assetText(x.trace.network), seen = new Set<string>(), out: (string | number | null)[][] = [];
  for (const r of x.readings.values()) for (const t of r.transfers) {
    const key = [t.tx, t.kind, t.n, t.from, t.to, t.asset].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const a = text(t.asset, t.amount, true) as { amount: string; symbol: string };
    out.push([new Date(t.at).toISOString(), t.tx, t.from ?? "newly issued", x.known.get(t.from ?? "")?.name ?? "", t.to, x.known.get(t.to)?.name ?? "", a.amount, a.symbol, price2(x.price(t.asset, t.amount)), t.kind.toLowerCase(), t.shared ? "yes" : "no", t.mixed ? "yes" : "no"]);
  }
  return { trace: x.trace, rows: out.sort((a, b) => (String(a[0]) < String(b[0]) ? 1 : -1)) };
}
const price2 = (v: number | null) => (v === null ? null : v.toFixed(2));
