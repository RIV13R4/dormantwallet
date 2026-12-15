"use client";
import Link from "next/link";
import type { FormEvent } from "react";
import { send, useAction } from "./actions";
import { INCIDENT_CATEGORIES, STATUSES, VULN_CATEGORIES } from "@/server/intelligence/sources";

const CONFIDENCE = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
const values = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)])); };
const Field = ({ name, label, value, hint, type = "text", required, wide, ...rest }: { name: string; label: string; value?: string | null; hint?: string; type?: string; required?: boolean; wide?: boolean; max?: string; maxLength?: number; pattern?: string }) => (
  <label className={wide ? "sm:col-span-2 xl:col-span-3" : ""}><span className="lbl">{label}{!required && <span className="text-mute"> (optional)</span>}</span><input name={name} type={type} defaultValue={value ?? ""} required={required} placeholder={hint} autoComplete="off" className="field" {...rest} /></label>
);
const Area = ({ name, label, value, hint, required, rows = 4, min, max }: { name: string; label: string; value?: string | null; hint?: string; required?: boolean; rows?: number; min?: number; max: number }) => (
  <label className="sm:col-span-2 xl:col-span-3"><span className="lbl">{label}{!required && <span className="text-mute"> (optional)</span>}</span><textarea name={name} rows={rows} defaultValue={value ?? ""} required={required} minLength={min} maxLength={max} placeholder={hint} className="field py-2" style={{ height: "auto" }} /></label>
);
const Choice = ({ name, label, value, options, none }: { name: string; label: string; value?: string | null; options: Record<string, string>; none?: string }) => (
  <label><span className="lbl">{label}</span><select name={name} defaultValue={value ?? ""} className="field">{none && <option value="">{none}</option>}{Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
);
const Failed = ({ text }: { text: string }) => (text ? <p role="alert" className="col-span-full text-sm text-bad">{text}</p> : null);

/** Your own opinion of a record. What its source published is not touched. */
export function ReviewForm({ url, value }: { url: string; value: { status: string; confidence: string; reviewNote: string | null } }) {
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { const v = values(e); void run(() => send("PATCH", url, v)); }}>
      <Choice name="status" label="Status" value={value.status} options={STATUSES} /><Choice name="confidence" label="Confidence" value={value.confidence} options={CONFIDENCE} />
      <Area name="reviewNote" label="Notes" value={value.reviewNote} max={4000} />
      <div className="col-span-full"><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Save review"}</button></div><Failed text={error} />
    </form>
  );
}

export type RecordValue = Record<string, string | null>;
export function RecordForm({ kind, id, value = {} }: { kind: "vulnerability" | "incident"; id?: number; value?: RecordValue }) {
  const { busy, error, run, router } = useAction();
  const finding = kind === "vulnerability";
  const api = finding ? "/api/vulnerabilities" : "/api/incidents", page = finding ? "/vulnerabilities" : "/exposure";
  return (
    <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" onSubmit={(e) => { const v = values(e); void run(async () => { if (id) await send("PUT", `${api}/${id}`, v); else router.push(`${page}/${(await send<{ id: number }>("POST", api, v)).id}`); }); }}>
      {finding ? <>
        <Field name="identifier" label="Published identifier" value={value.identifier} hint="CVE or GHSA, if it has one" maxLength={60} /><Field name="affectedSoftware" label="Affected software" value={value.affectedSoftware} required maxLength={300} /><Choice name="category" label="Subject" value={value.category ?? "OTHER"} options={VULN_CATEGORIES} />
        <Field name="title" label="Title" value={value.title} required wide maxLength={300} /><Area name="description" label="What was published, in your words or quoted" value={value.description} required rows={6} max={10_000} />
        <Field name="affectedVersions" label="Affected versions" value={value.affectedVersions} maxLength={500} /><Field name="fixedIn" label="Fixed in" value={value.fixedIn} maxLength={300} /><Field name="publishedAt" label="Publication date" type="date" value={value.publishedAt} required />
        <Choice name="severity" label="Published severity" value={value.severity} none="Not stated by the source" options={{ CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low" }} /><Field name="cvss" label="Published CVSS score" value={value.cvss} hint="0.0 to 10.0" maxLength={4} />
      </> : <>
        <Field name="name" label="Name of the incident" value={value.name} required maxLength={200} /><Field name="organisation" label="Organisation or software" value={value.organisation} required maxLength={200} /><Field name="technology" label="Affected technology" value={value.technology} maxLength={200} />
        <Area name="description" label="What happened, as published" value={value.description} required rows={6} max={10_000} /><Area name="impact" label="Impact" value={value.impact} max={2000} rows={2} /><Area name="remediation" label="Remedy" value={value.remediation} max={2000} rows={2} />
        <Choice name="category" label="Kind" value={value.category ?? "OTHER"} options={INCIDENT_CATEGORIES} /><Field name="publishedAt" label="Date" type="date" value={value.publishedAt} required />
      </>}
      <Choice name="confidence" label="Confidence" value={value.confidence ?? "MEDIUM"} options={CONFIDENCE} />
      <Field name={finding ? "evidenceUrl" : "sourceUrl"} label="Public source (https)" type="url" value={value.evidenceUrl ?? value.sourceUrl} required wide pattern="https://.+" maxLength={600} hint="https://" />
      <p className="col-span-full text-xs text-mute">Never write keys, recovery phrases, passwords or personal data, and never link to leaked material. Link to the report about it.</p>
      <div className="col-span-full flex gap-2"><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : id ? "Save changes" : "Add record"}</button>{!id && <Link href={page} className="btn">Cancel</Link>}</div><Failed text={error} />
    </form>
  );
}

export function LinkForm({ walletId, records }: { walletId: string; records: string[] }) {
  const { busy, error, run } = useAction();
  return (
    <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" onSubmit={(e) => { const form = e.currentTarget; const v = values(e); void run(() => send("POST", "/api/assessments", { ...v, walletId, aboutThisWallet: v.aboutThisWallet === "on" })).then((ok) => ok && form.reset()); }}>
      <p className="col-span-full text-soft">Only for a wallet that a public document names. The age of the wallet, the years in which it was used, its balance and its class are not evidence, and nothing is suggested here from them.</p>
      <label className="sm:col-span-2 xl:col-span-1"><span className="lbl">Finding or incident of the library</span><input name="record" list="library-records" required maxLength={300} autoComplete="off" className="field" placeholder="Identifier or exact name" /><datalist id="library-records">{records.map((r) => <option key={r} value={r} />)}</datalist></label>
      <label className="sm:col-span-2"><span className="lbl">Evidence about this wallet (https)</span><input name="evidenceUrl" type="url" required pattern="https://.+" maxLength={600} autoComplete="off" className="field" placeholder="https://" /></label>
      <Area name="note" label="What the evidence shows about this wallet" required min={40} max={4000} hint="Who says it, where in the document, and how it identifies this address" />
      <label className="col-span-full flex items-start gap-2"><input type="checkbox" name="aboutThisWallet" required className="mt-1 size-4 accent-[#b5f22b]" /><span>The evidence is about this particular address, not about old wallets or about a program in general.</span></label>
      <div className="col-span-full"><button className="btn btn-main" disabled={busy}>{busy ? "Linking…" : "Link record"}</button></div><Failed text={error} />
    </form>
  );
}

export const PrintButton = () => <button type="button" className="btn btn-main" onClick={() => window.print()}>Print or save as PDF</button>;
