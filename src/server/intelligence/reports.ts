/** Reports: one structure, shown as a page, as Markdown and as JSON, so that the three say the same. Every figure is read from the database. */
import { networkInfo } from "@/networks";
import { CLASS_NAME, EXPLORER, stamp } from "@/lib/format";
import { db } from "../db";
import type { Component } from "../domain/dormancy";
import { formatUnits } from "../domain/units";
import { getSettings } from "../settings";
import { evidenceStatus, SEVERITIES, sourceStates } from "./records";
import { catalogue, INCIDENT_CATEGORIES, NOT_STATED, STATUSES, VULN_CATEGORIES } from "./sources";

type Row = { label: string; value: string; how: string };
type Cell = string | { text: string; url: string };
export type Section = { title: string; note?: string; rows?: Row[]; table?: { head: string[]; rows: Cell[][] } };
export type Report = { title: string; subject: string; generatedAt: string; sections: Section[]; sources: { name: string; url: string | null; note: string }[]; limits: string[] };

const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? "Unknown";
const amount = (v: { toFixed(): string } | null, decimals: number) => (v ? formatUnits(v.toFixed(), decimals) : "Not read yet");
const eur = (v: { toFixed(n: number): string } | null) => (v ? v.toFixed(2) : "Not valued");
export const PART: Record<Component["key"], string> = { inactivity: "Time without movement", spending: "Time without spending", density: "Low activity over its life", recent: "Quiet recently" };

export async function walletReport(id: bigint, now = new Date()): Promise<Report | null> {
  const w = await db.wallet.findUnique({ where: { id }, include: { network: true, risks: { orderBy: { id: "asc" }, include: { vulnerability: { include: { source: true } }, incident: { include: { source: true } } } }, scores: { orderBy: { at: "desc" }, take: 1 } } });
  if (!w) return null;
  const n = w.network;
  const [price, block, stored, tokens, settings] = await Promise.all([
    db.tokenPrice.findFirst({ where: { networkId: n.id }, orderBy: { at: "desc" } }),
    // Fast chains have several blocks in one second: only a single one can be named.
    db.blockchainBlock.findMany({ where: { networkId: n.id, time: w.seenFirstAt }, take: 2 }).then((b) => (b.length === 1 ? b[0] : null)),
    db.walletActivity.count({ where: { walletId: id } }),
    db.walletBalance.findMany({ where: { walletId: id, tokenId: { not: null } }, orderBy: [{ tokenId: "asc" }, { observedAt: "desc" }, { id: "desc" }], distinct: ["tokenId"], include: { token: true } }),
    getSettings(),
  ]);
  const account = n.model === "ACCOUNT";
  const sources = networkInfo(n.key)?.sources ?? [];
  const read = `Read from the public chain on ${stamp(w.balanceCheckedAt)}`;
  const history = w.historyCheckedAt ? `From the history read on ${stamp(w.historyCheckedAt)}` : "Its history has not been read";
  const held = tokens.filter((t) => !t.amount.isZero());
  const score = w.scores[0];
  const t = settings.thresholds;
  const limits = `Limits in Settings, in years: dormant ${t.dormant}, long dormant ${t.long}, deep dormant ${t.deep}, ancient ${t.ancient}`;
  const sections: Section[] = [
    { title: "Balance", rows: [
      { label: "Native balance", value: `${amount(w.balance, n.decimals)} ${n.symbol}`, how: w.balanceCheckedAt ? read : "Not read yet" },
      { label: "Value in EUR", value: eur(w.valueEur), how: price ? `Balance at the stored price. Latest price: ${price.eur.toFixed()} EUR, ${price.source}, ${stamp(price.at)}` : "No price stored" },
      { label: "Value in USD", value: eur(w.valueUsd), how: price ? `Latest price: ${price.usd.toFixed()} USD, ${price.source}, ${stamp(price.at)}` : "No price stored" },
      ...held.map((b) => ({ label: `Token ${b.token!.symbol}`, value: formatUnits(b.amount.toFixed(), b.token!.decimals), how: `Contract ${b.token!.contract}, observed on ${stamp(b.observedAt)}. Not included in the native value` })),
    ] },
    { title: "Dates", rows: [
      { label: "First activity", value: w.firstActivityAt ? stamp(w.firstActivityAt) : `Unknown, at the latest ${stamp(w.seenFirstAt)}`, how: w.firstActivityAt ? history : "First block read by this system in which it appears" },
      { label: "Last movement", value: w.lastActivityAt ? stamp(w.lastActivityAt) : "Unknown", how: history },
      { label: "Last receipt", value: w.lastIncomingAt ? stamp(w.lastIncomingAt) : "Not dated", how: history },
      { label: "Last spend", value: w.neverSpent ? "Never spent" : w.lastOutgoingAt ? stamp(w.lastOutgoingAt) : "Not dated", how: history },
      { label: account ? "Transactions sent" : "Transactions", value: w.txCount === null ? "Unknown" : String(w.txCount), how: `${stored} stored in this system` },
      { label: "First block read in which it appears", value: stamp(w.seenFirstAt), how: block ? `Block ${block.height}, read from ${block.source} on ${stamp(block.scannedAt)}` : "Date of the block, not of the reading" },
    ] },
    { title: "Dormancy", note: `${limits}.`, rows: [
      { label: "Class by spending", value: CLASS_NAME[w.spendClass], how: "Time since the last spend, or since the first receipt if it never spent" },
      { label: "Class by movement", value: CLASS_NAME[w.classification], how: "Time since the last transaction of any kind" },
      { label: "Dormancy Score", value: w.score === null ? "Not scored" : `${w.score} of 100`, how: score ? `Method ${score.methodVersion}, calculated on ${stamp(score.at)}` : "Not calculated" },
      ...((score?.components ?? []) as Component[]).map((c) => ({ label: `Score: ${PART[c.key]}`, value: c.value === null ? "Unknown, left out" : `${(c.value * c.weight).toFixed(1)} of ${c.weight}`, how: "Part of the score. Unknown parts are left out and the rest is scaled to 100" })),
      { label: "Confidence", value: w.confidence[0] + w.confidence.slice(1).toLowerCase(), how: w.confidenceNote ?? (w.historyCheckedAt ? "The listed history adds up exactly to the balance" : "Its history has not been read") },
    ] },
    { title: "Linked evidence", note: `Historical risk status: ${evidenceStatus(w.risks.length)}. Records are linked by a person who cites evidence about this wallet. This is a count, not a risk score.`,
      ...(w.risks.length > 0 && { table: { head: ["Record", "Published by", "What the evidence shows", "Evidence", "Linked"], rows: w.risks.map((r) => {
        const record = r.vulnerability ? { text: `${r.vulnerability.identifier}: ${r.vulnerability.title}`, url: r.vulnerability.evidenceUrl } : { text: r.incident!.name, url: r.incident!.sourceUrl };
        return [record, (r.vulnerability ?? r.incident)!.source?.name ?? "Entered by an administrator", r.note, { text: r.evidenceUrl, url: r.evidenceUrl }, `${r.createdBy}, ${day(r.createdAt)}`];
      }) } }) },
  ];
  return {
    title: "Wallet report", subject: `${n.name} ${w.address}`, generatedAt: now.toISOString(), sections,
    sources: [{ name: "Public explorer", url: (EXPLORER[n.key]?.address ?? "") + w.address || null, note: "To check the balance and the history independently." },
      ...sources.map((s) => ({ name: s.name, url: null, note: `${s.purpose}. ${s.limitations}` })),
      ...(price ? [{ name: price.source, url: null, note: "Prices." }] : []),
      ...[...new Map(w.risks.flatMap((r) => { const s = (r.vulnerability ?? r.incident)!.source; return s ? [[s.key, { name: s.name, url: s.url || null, note: s.note }] as const] : []; })).values()]],
    limits: [n.coverageNote, "The sources listed are the ones configured for this network. The database does not keep which of them answered each reading.",
      "Inactive does not mean abandoned. The age of a wallet, its class and its balance say nothing about its security.", "This system does not know which software created an address or who owns it, and it does not test keys.",
      ...(w.risks.length ? [] : ["No evidence recorded means that nobody has linked any. It does not mean that the wallet is safe."])].filter(Boolean),
  };
}

/** Every finding falls in one row, so that the table adds up to the total. */
export function severityKey(severity: string | null): string {
  const word = /^[A-Z]+/.exec(severity ?? "")?.[0] ?? "";
  return !word || SEVERITIES.some((s) => s === word) ? word : "OTHER";
}
const MAX_ROWS = 500;
export type Period = { from?: Date; to?: Date };
export async function libraryReport({ from, to }: Period, now = new Date()): Promise<Report> {
  const publishedAt = from || to ? { ...(from && { gte: from }), ...(to && { lt: new Date(to.getTime() + 86_400_000) }) } : undefined;
  const where = { publishedAt, status: { not: "NOT_RELEVANT" } };
  const [states, findings, incidents, discarded, linked] = await Promise.all([
    sourceStates(),
    db.vulnerability.findMany({ where, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], include: { source: true } }),
    db.securityIncident.findMany({ where, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], include: { source: true } }),
    Promise.all([db.vulnerability.count({ where: { publishedAt, status: "NOT_RELEVANT" } }), db.securityIncident.count({ where: { publishedAt, status: "NOT_RELEVANT" } })]).then(([a, b]) => a + b),
    db.walletRiskAssessment.findMany({ select: { walletId: true } }),
  ]);
  const tally = <T,>(items: T[], names: Record<string, string>, key: (x: T) => string) => Object.entries(names).map(([k, name]) => [name, String(items.filter((x) => key(x) === k).length)]).filter(([, n]) => n !== "0");
  const severity = Object.fromEntries([...SEVERITIES.map((s) => [s, s[0] + s.slice(1).toLowerCase()]), ["OTHER", "Other word"], ["", NOT_STATED]]);
  const span = from && to ? `published from ${day(from)} to ${day(to)}` : from ? `published since ${day(from)}` : to ? `published until ${day(to)}` : "whole library";
  const how = "Records in the library";
  const cut = (n: number) => (n > MAX_ROWS ? `Only the newest ${MAX_ROWS} of ${n} are listed.` : undefined);
  return {
    title: "Security intelligence report", subject: span[0].toUpperCase() + span.slice(1), generatedAt: now.toISOString(),
    sections: [
      { title: "Summary", rows: [
        { label: "Findings", value: String(findings.length), how }, { label: "Incidents", value: String(incidents.length), how },
        { label: "Confirmed", value: String([...findings, ...incidents].filter((x) => x.status === "CONFIRMED").length), how: "Marked as confirmed by a person" },
        { label: "Left out", value: String(discarded), how: "Reviewed as not relevant" },
        { label: "Wallets with linked evidence", value: String(new Set(linked.map((l) => l.walletId)).size), how: `Links made by a person, in any period: ${linked.length}` },
      ] },
      { title: "Sources", table: { head: ["Source", "Findings in the period", "Incidents in the period", "Last read", "Last problem"], rows: states.map((s) => [s.url ? { text: s.name, url: s.url } : s.name, String(findings.filter((f) => f.sourceId === s.id).length), String(incidents.filter((i) => i.sourceId === s.id).length), s.key === "manual" ? "Not applicable" : stamp(s.lastSyncAt), s.lastError ?? "None"]) } },
      { title: "Findings by severity", table: { head: ["Severity, as published", "Findings"], rows: tally(findings, severity, (f) => severityKey(f.severity)) } },
      { title: "Findings by subject", note: "The subject is assigned by this system from the words of the text.", table: { head: ["Subject", "Findings"], rows: tally(findings, VULN_CATEGORIES, (f) => f.category) } },
      { title: "Incidents by kind", table: { head: ["Kind", "Incidents"], rows: tally(incidents, INCIDENT_CATEGORIES, (i) => i.category) } },
      { title: "Findings", note: cut(findings.length), table: { head: ["Published", "Finding", "Software", "Severity", "Fixed in", "Source", "Review"], rows: findings.slice(0, MAX_ROWS).map((f) => [day(f.publishedAt), { text: `${f.identifier}: ${f.title}`, url: f.evidenceUrl }, f.affectedSoftware, [f.severity, f.cvss?.toFixed(1)].filter(Boolean).join(" ") || NOT_STATED, f.fixedIn ?? NOT_STATED, f.source.name, STATUSES[f.status as keyof typeof STATUSES] ?? f.status]) } },
      { title: "Incidents", note: cut(incidents.length), table: { head: ["Date", "Incident", "Impact", "Remedy", "Source", "Review"], rows: incidents.slice(0, MAX_ROWS).map((i) => [day(i.publishedAt), { text: i.name, url: i.sourceUrl }, i.impact ?? NOT_STATED, i.remediation ?? NOT_STATED, i.source?.name ?? "Entered by an administrator", STATUSES[i.status as keyof typeof STATUSES] ?? i.status]) } },
    ],
    sources: states.map((s) => ({ name: s.name, url: s.url || null, note: catalogue(s.key)?.note ?? s.note })),
    limits: ["The library holds what these sources publish and the search rules select. A subject that does not appear may still exist.", "A published weakness of a program says nothing about a particular wallet. The links between records and wallets are made by a person, with evidence.",
      "The date of an incident is the one its source gives. Anything the source does not say is shown as not stated."],
  };
}

/** Published text goes into the file as text: neither Markdown nor HTML of a third party takes effect. */
const md = (s: string) => s.replace(/\s+/g, " ").replace(/([\\`*_|<>[\]#])/g, "\\$1");
const mdCell = (c: Cell) => (typeof c === "string" ? md(c) : !/^https?:/i.test(c.url) ? md(c.text) : `${md(c.text)} <${c.url.replace(/[<>|\s]/g, encodeURIComponent)}>`);
const mdTable = (head: string[], rows: Cell[][]) => [`| ${head.map(md).join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(mdCell).join(" | ")} |`)];
export function toMarkdown(r: Report): string {
  return [`# DORMANTWALLET: ${r.title}`, "", md(r.subject), "", `Generated on ${stamp(r.generatedAt)}.`, "",
    ...r.sections.flatMap((s) => [`## ${s.title}`, "", ...(s.note ? [md(s.note), ""] : []), ...(s.rows ? [...mdTable(["Figure", "Value", "How it was obtained"], s.rows.map((x) => [x.label, x.value, x.how])), ""] : []),
      ...(s.table ? (s.table.rows.length ? [...mdTable(s.table.head, s.table.rows), ""] : ["None in this period.", ""]) : [])]),
    "## Sources", "", ...r.sources.map((s) => `- ${mdCell(s.url ? { text: s.name, url: s.url } : s.name)}. ${md(s.note)}`), "", "## Limits", "", ...r.limits.map((l) => `- ${md(l)}`), ""].join("\n");
}

/** What both download addresses answer. */
export function download(r: Report, format: string | null, name: string): Response {
  const asJson = format === "json";
  return new Response(asJson ? JSON.stringify(r, null, 2) : toMarkdown(r), { headers: { "content-type": asJson ? "application/json; charset=utf-8" : "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="${name}-${r.generatedAt.slice(0, 10)}.${asJson ? "json" : "md"}"`, "cache-control": "no-store" } });
}
/** Dates of the address bar: an unusable one is ignored. */
export function period(q: { from?: string | null; to?: string | null }): Period {
  const d = (s?: string | null) => { const x = s && /^\d{4}-\d\d-\d\d$/.test(s) ? new Date(`${s}T00:00:00Z`) : undefined; return x && !isNaN(x.getTime()) ? x : undefined; };
  return { from: d(q.from), to: d(q.to) };
}
