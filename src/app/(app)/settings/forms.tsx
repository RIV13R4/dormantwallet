"use client";
import { useState, type ReactNode } from "react";
import { send, useAction } from "@/components/actions";
import { ALERT_NAME } from "@/components/ui";
import type { Settings } from "@/server/settings";

const Num = ({ name, label, v, step = 1, note }: { name: string; label: string; v: number; step?: number; note?: string }) => <label><span className="lbl">{label}</span><input name={name} type="number" min={0} step={step} defaultValue={v} required className="field" />{note && <span className="mt-1 block text-xs text-mute">{note}</span>}</label>;
const Check = ({ name, label, v, note }: { name: string; label: string; v: boolean; note: string }) => <label className="flex gap-2.5"><input type="checkbox" name={name} defaultChecked={v} className="mt-0.5 size-4 shrink-0 accent-[#b5f22b]" /><span>{label}<span className="block text-xs text-mute">{note}</span></span></label>;

export function SettingsForm({ value }: { value: Settings }) {
  const { busy, error, run } = useAction();
  const [ok, setOk] = useState(false);
  return (
    <form className="space-y-5" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const n = (k: string) => Number(f.get(k));
      void run(() => send("PUT", "/api/settings", { minBalanceEur: n("minBalanceEur"), minInactiveYears: n("minInactiveYears"), thresholds: { dormant: n("dormant"), long: n("long"), deep: n("deep"), ancient: n("ancient") }, currency: f.get("currency"), maxWallets: n("maxWallets"), recheckDays: n("recheckDays"), autopilot: f.has("autopilot"), followChain: f.has("followChain"), registerFromLive: f.has("registerFromLive"), alertActive: f.has("alertActive") })).then(setOk);
    }}>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Num name="minBalanceEur" label="Minimum balance (€)" v={value.minBalanceEur} note="Wallets below it are not analysed" /><Num name="minInactiveYears" label="Minimum inactivity (years)" v={value.minInactiveYears} step={0.5} note="Starting filter of the database" />
        <label><span className="lbl">Main currency</span><select name="currency" defaultValue={value.currency} className="field"><option>EUR</option><option>USD</option></select></label><Num name="recheckDays" label="Recheck balances every (days)" v={value.recheckDays} />
        <Num name="dormant" label="Dormant from (years)" v={value.thresholds.dormant} step={0.5} /><Num name="long" label="Long dormant from" v={value.thresholds.long} step={0.5} /><Num name="deep" label="Deep dormant from" v={value.thresholds.deep} step={0.5} /><Num name="ancient" label="Ancient from" v={value.thresholds.ancient} step={0.5} />
        <Num name="maxWallets" label="Address limit" v={value.maxWallets} note="Historical scans stop here" />
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"><Check name="autopilot" label="Scan history automatically" v={value.autopilot} note="Starts a finer pass when one ends" /><Check name="followChain" label="Follow new blocks" v={value.followChain} note="Needed for alerts on the networks read block by block" /><Check name="registerFromLive" label="Add addresses from new blocks" v={value.registerFromLive} note="They are active by definition and fill the index fast" /><Check name="alertActive" label="Alerts for active wallets too" v={value.alertActive} note="Otherwise only dormant wallets raise them" /></div>
      <p className="flex items-center gap-3"><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button><span role="status" className={error ? "text-bad" : "text-soft"}>{error || (ok && "Saved. Wallets are being reclassified.")}</span></p>
    </form>
  );
}

/** One part of the settings. The server keeps the rest as it is. */
function Part({ children, read, note }: { children: ReactNode; read: (f: FormData) => Partial<Settings>; note: string }) {
  const { busy, error, run } = useAction();
  const [ok, setOk] = useState(false);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => send("PUT", "/api/settings", read(f))).then(setOk); }}>
      {children}
      <p className="flex flex-wrap items-center gap-3"><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Save"}</button><span role="status" className={error ? "text-bad" : "text-soft"}>{error || (ok && note)}</span></p>
    </form>
  );
}

export function AlertsForm({ value }: { value: Settings }) {
  return (
    <Part note="Saved. It applies to the next analysis." read={(f) => ({ alertTypes: f.getAll("type") as Settings["alertTypes"], alertMinPercent: Number(f.get("percent")), alertMinEur: Number(f.get("eur")) })}>
      <div className="flex flex-wrap gap-x-6 gap-y-2">{Object.entries(ALERT_NAME).map(([k, name]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" name="type" value={k} defaultChecked={value.alertTypes.includes(k as Settings["alertTypes"][number])} className="size-4 accent-[#b5f22b]" />{name}</label>)}</div>
      <div className="grid max-w-xl grid-cols-2 gap-4"><Num name="percent" label="Smallest change (%)" v={value.alertMinPercent} step={0.01} /><Num name="eur" label="Smallest change (€)" v={value.alertMinEur} step={0.01} /></div>
      <p className="text-xs text-mute">The smallest change is for “{ALERT_NAME.BALANCE_CHANGE}” and “{ALERT_NAME.TOKEN_MOVEMENT}” only, and reaching one of the two is enough. 0 does not use that limit; both at 0 let any change through. Some tokens grow a little every day without any transaction.</p>
    </Part>
  );
}

export type WorkerRow = { name: string; title: string; seconds: number; normal: number; min: number; max: number; slots: number | null; normalSlots: number };
export function WorkersForm({ rows }: { rows: WorkerRow[] }) {
  const read = (f: FormData) => {
    const take = (prefix: string, normal: (r: WorkerRow) => number | null) => Object.fromEntries(rows.flatMap((r) => { const v = Number(f.get(`${prefix}:${r.name}`)); return v && v !== normal(r) ? [[r.name, v]] : []; }));
    return { every: take("every", (r) => r.normal), concurrency: take("slots", () => null) } as Partial<Settings>;
  };
  return (
    <Part note="Saved. The workers apply it within half a minute, without a restart." read={read}>
      <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Worker</th><th>Seconds between runs</th><th>Allowed</th><th>Runs at the same time</th></tr></thead><tbody>{rows.map((r) => (
        <tr key={r.name}><td className="font-medium">{r.title}</td><td><input name={`every:${r.name}`} type="number" min={r.min} max={r.max} defaultValue={r.seconds} placeholder={String(r.normal)} aria-label={`${r.title}: seconds between runs`} className="field w-32" /></td>
          <td className="text-xs whitespace-nowrap text-mute">{r.min.toLocaleString("en-GB")} to {r.max.toLocaleString("en-GB")}, normally {r.normal.toLocaleString("en-GB")}</td>
          <td><input name={`slots:${r.name}`} type="number" min={1} max={20} defaultValue={r.slots ?? ""} placeholder={`Automatic (${r.normalSlots})`} aria-label={`${r.title}: runs at the same time`} className="field w-40" /></td></tr>))}</tbody></table></div>
      <p className="text-xs text-mute">Empty means normal. Each network runs at most once at a time in each worker, and the pace of every source is kept whatever is set here. Fewer runs use less memory and fewer database connections, but networks wait for each other and, in Transaction analysis, so do the checks asked for by hand.</p>
    </Part>
  );
}

const KEEP = [["alerts", "Alerts already read"], ["scores", "Old dormancy scores"], ["usage", "Daily use of the sources"], ["audit", "Audit log"]] as const;
export function RetentionForm({ value }: { value: Settings["retention"] }) {
  return (
    <Part note="Saved. The next daily cleaning applies it." read={(f) => ({ retention: Object.fromEntries(KEEP.map(([k]) => [k, Number(f.get(k))])) as Settings["retention"] })}>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{KEEP.map(([k, label]) => <Num key={k} name={k} label={`${label} (days)`} v={value[k]} />)}</div>
      <p className="text-xs text-mute">0 keeps everything; otherwise at least 30 days. Deleted records cannot be recovered except from a backup. New alerts, the last score of each wallet, wallets, balances and blocks are never deleted. Expired sessions always are.</p>
    </Part>
  );
}

export function ProviderForm({ p }: { p: { key: string; name: string; enabled: boolean; minIntervalMs: number; dailyQuota: number | null } }) {
  const { busy, error, run } = useAction();
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => send("PATCH", `/api/providers/${p.key}`, { enabled: f.has("enabled"), minIntervalMs: Number(f.get("gap")), dailyQuota: f.get("quota") ? Number(f.get("quota")) : null })); }}>
      <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="enabled" defaultChecked={p.enabled} className="size-4 accent-[#b5f22b]" />On</label>
      <input name="gap" type="number" min={50} defaultValue={p.minIntervalMs} aria-label={`${p.name}: milliseconds between requests`} title="Milliseconds between requests" className="field w-24" />
      <input name="quota" type="number" min={0} defaultValue={p.dailyQuota ?? ""} placeholder="No limit" aria-label={`${p.name}: requests a day`} title="Requests a day" className="field w-28" />
      <button className="btn" disabled={busy}>{busy ? "…" : "Save"}</button>{error && <span role="alert" className="text-xs text-bad">{error}</span>}
    </form>
  );
}
