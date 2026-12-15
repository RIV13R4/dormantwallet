import Link from "next/link";
import type { ReactNode } from "react";
import { PageHead, Panel, State } from "./ui";
import { PrintButton } from "./intel-forms";
import { ago, int, stamp } from "@/lib/format";
import type { Report } from "@/server/intelligence/reports";
import { NOT_STATED, STATUSES } from "@/server/intelligence/sources";

export const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer noopener" className="break-words hover:text-acid">{children} ↗</a>;
export const Stated = ({ children }: { children: string | null | undefined }) => (children ? <>{children}</> : <span className="text-mute">{NOT_STATED}</span>);
/** Identifiers of ours are not shown as if somebody had published them. */
export const published = (identifier: string) => (/^(MANUAL-|bitcoincore\.org\/)/.test(identifier) ? "No published identifier" : identifier);

const STATE: Record<string, string> = { UNREVIEWED: "UNUSED", IN_REVIEW: "RUNNING", CONFIRMED: "OK", NOT_RELEVANT: "OFF" };
export const ReviewState = ({ value }: { value: string }) => <State value={STATE[value] ?? "UNUSED"} text={STATUSES[value as keyof typeof STATUSES] ?? value} />;

const TONE: Record<string, string> = { CRITICAL: "border-bad text-bad font-semibold", HIGH: "border-[#8a4a2e] text-[#f0a07c]", MEDIUM: "border-[#5a4713] text-warn", LOW: "border-edge text-soft" };
/** The word and the score exactly as published, or nothing. */
export function Severity({ value, cvss }: { value: string | null; cvss?: string | null }) {
  if (!value && !cvss) return <span className="text-xs text-mute">{NOT_STATED}</span>;
  const [word] = (value ?? "").split(" ");
  // Given by a source that is not the main one of the record.
  const origin = /(?:, |\()(NVD|GitHub|Electrum)\)$/.exec(value ?? "")?.[1];
  return <span className={`inline-block rounded-[5px] border px-2 py-px text-xs whitespace-nowrap ${TONE[word] ?? "border-edge text-soft"}`} title={value ?? undefined}>{[word && word[0] + word.slice(1).toLowerCase(), cvss, origin && `(${origin})`].filter(Boolean).join(" ")}</span>;
}

/** Plain GET form: each view has its own address. */
export function Filters({ path, value, sources, selects }: { path: string; value: Record<string, unknown>; sources: { key: string; name: string }[]; selects: { name: string; label: string; options: Record<string, string> }[] }) {
  const all = [{ name: "source", label: "Source", options: Object.fromEntries(sources.map((s) => [s.key, s.name])) }, ...selects];
  const v = (k: string) => String(value[k] ?? "");
  return (
    <form key={JSON.stringify(value)} action={path} className="panel mb-4 grid grid-cols-2 items-end gap-3 p-4 md:grid-cols-4 xl:grid-cols-8">
      <label className="col-span-2"><span className="lbl">Search</span><input name="q" defaultValue={v("q")} maxLength={120} className="field" autoComplete="off" /></label>
      {all.map((s) => <label key={s.name}><span className="lbl">{s.label}</span><select name={s.name} defaultValue={v(s.name)} className="field"><option value="">All</option>{Object.entries(s.options).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>)}
      <label><span className="lbl">Status</span><select name="status" defaultValue={v("status")} className="field"><option value="">All but not relevant</option><option value="ALL">All</option>{Object.entries(STATUSES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label><span className="lbl">From year</span><input name="from" type="number" min={1990} max={2100} defaultValue={v("from")} className="field" /></label><label><span className="lbl">To year</span><input name="to" type="number" min={1990} max={2100} defaultValue={v("to")} className="field" /></label>
      <div className="col-span-2 flex gap-2"><button className="btn btn-main">Apply filters</button><Link href={path} className="btn">Reset</Link></div>
    </form>
  );
}
export function Pages({ path, value, total, page, size }: { path: string; value: Record<string, unknown>; total: number; page: number; size: number }) {
  const last = Math.max(1, Math.ceil(total / size));
  const href = (p: number) => `${path}?${new URLSearchParams(Object.entries({ ...value, page: p }).map(([k, v]) => [k, String(v ?? "")]).filter(([, v]) => v))}`;
  return last > 1 ? <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-3">{page > 1 && <Link className="btn" href={href(Math.min(page - 1, last))}>Previous</Link>}<span className="text-sm text-soft">Page {page} of {int(last)}</span>{page < last && <Link className="btn" href={href(page + 1)}>Next</Link>}</nav> : null;
}

type SourceState = { key: string; name: string; url: string; note: string; lastSyncAt: Date | null; lastError: string | null; _count: { vulnerabilities: number; incidents: number } };
export const Sources = ({ items, of }: { items: SourceState[]; of: "vulnerabilities" | "incidents" }) => (
  <Panel title="Sources" flush className="mt-4"><table className="tbl"><thead><tr><th>Source</th><th className="num">Records</th><th>Last read</th><th>Last problem</th></tr></thead><tbody>{items.filter((s) => s.key === "manual" || (of === "incidents") === (s.key === "hibp")).map((s) => (
    <tr key={s.key}><td className="min-w-64"><b className="font-medium">{s.url ? <Out href={s.url}>{s.name}</Out> : s.name}</b><span className="block text-xs text-mute">{s.note}</span></td><td className="num">{int(s._count[of])}</td><td className="whitespace-nowrap">{s.key === "manual" ? "–" : s.lastSyncAt ? ago(s.lastSyncAt) : "Never"}</td><td className="max-w-md text-xs text-soft">{s.lastError ?? "None"}</td></tr>))}</tbody></table></Panel>
);

type Linked = { id: bigint; walletId: bigint; createdAt: Date; wallet: { address: string; network: { name: string } } };
export const LinkedWallets = ({ items }: { items: Linked[] }) => (
  <Panel title="Wallets linked with evidence">{items.length ? <ul className="space-y-1.5">{items.map((a) => <li key={a.id.toString()}><Link href={`/wallets/${a.walletId}?tab=security`} className="font-mono text-[13px] break-all hover:text-acid">{a.wallet.address}</Link><span className="block text-xs text-mute">{a.wallet.network.name}, linked on {stamp(a.createdAt)}</span></li>)}</ul>
    : <p className="text-soft">None. A record is linked to a wallet only by an administrator, with a public source about that wallet.</p>}</Panel>
);

/** On paper the menu and the buttons go away and the colours turn light. */
const PRINT = `@media print {
  :root { --color-base: #fff; --color-panel: #fff; --color-raised: #fff; --color-line: #bbb; --color-edge: #999; --color-ink: #000; --color-soft: #222; --color-mute: #444; --color-acid: #000; color-scheme: light; }
  html, body { background: #fff !important; } aside, .no-print { display: none !important; } main { padding: 0 !important; }
  .panel { border: 0 !important; border-radius: 0 !important; } .panel > div { overflow: visible !important; padding-left: 0 !important; padding-right: 0 !important; } .panel > header { padding-left: 0 !important; break-after: avoid; }
  .tbl { font-size: 10px; } .tbl th, .tbl td { white-space: normal !important; border-color: #ccc !important; padding: 4px 6px; vertical-align: top; } .tbl thead { display: table-header-group; } tr { break-inside: avoid; }
  @page { margin: 14mm; }
}`;
export function ReportView({ report: r, files, children }: { report: Report; files: string; children?: ReactNode }) {
  const file = (format: string) => `${files}${files.includes("?") ? "&" : "?"}format=${format}`;
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT }} />
      <PageHead title={r.title} text={<><span className="break-all">{r.subject}</span><span className="block text-sm text-mute">DORMANTWALLET, generated on {stamp(r.generatedAt)}</span></>}><span className="no-print flex flex-wrap gap-2"><PrintButton /><a className="btn" href={file("md")}>Download Markdown</a><a className="btn" href={file("json")}>Download JSON</a></span></PageHead>
      {children}
      <div className="space-y-4">
        {r.sections.map((s) => <Panel key={s.title} title={s.title} flush>
          {s.note && <p className="px-4 pb-3 text-soft">{s.note}</p>}
          {s.rows && <table className="tbl"><thead><tr><th>Figure</th><th>Value</th><th>How it was obtained</th></tr></thead><tbody>{s.rows.map((x) => <tr key={x.label}><td className="font-medium">{x.label}</td><td className="break-all">{x.value}</td><td className="text-soft">{x.how}</td></tr>)}</tbody></table>}
          {s.table && (s.table.rows.length ? <table className="tbl"><thead><tr>{s.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{s.table.rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{typeof c === "string" ? c : <Out href={c.url}>{c.text}</Out>}</td>)}</tr>)}</tbody></table> : <p className="px-4 pb-4 text-mute">None in this period.</p>)}
        </Panel>)}
        <Panel title="Sources"><ul className="space-y-1.5">{r.sources.map((s, i) => <li key={i}><b className="font-medium">{s.url ? <Out href={s.url}>{s.name}</Out> : s.name}</b>. <span className="text-soft">{s.note}</span></li>)}</ul></Panel>
        <Panel title="Limits"><ul className="list-disc space-y-1.5 pl-5 text-soft">{r.limits.map((l) => <li key={l}>{l}</li>)}</ul></Panel>
      </div>
    </>
  );
}
