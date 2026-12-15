"use client";
import { useState } from "react";
import { send, useAction } from "@/components/actions";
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
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"><Check name="autopilot" label="Scan history automatically" v={value.autopilot} note="Starts a finer pass when one ends" /><Check name="followChain" label="Follow new blocks" v={value.followChain} note="Needed for reactivation alerts" /><Check name="registerFromLive" label="Add addresses from new blocks" v={value.registerFromLive} note="They are active by definition and fill the index fast" /><Check name="alertActive" label="Alerts for active wallets too" v={value.alertActive} note="Otherwise only dormant wallets raise them" /></div>
      <p className="flex items-center gap-3"><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button><span role="status" className={error ? "text-bad" : "text-soft"}>{error || (ok && "Saved. Wallets are being reclassified.")}</span></p>
    </form>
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
