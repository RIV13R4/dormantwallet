"use client";
import { send, useAction } from "@/components/actions";
export function NewScan({ networks }: { networks: { key: string; name: string; tipHeight: number | null }[] }) {
  const { busy, error, run } = useAction();
  return (
    <form className="grid grid-cols-2 items-end gap-3 md:grid-cols-5" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); void run(() => send("POST", "/api/scans", { network: f.get("network"), from: Number(f.get("from")), to: Number(f.get("to")), step: Number(f.get("step")) })).then((ok) => ok && form.reset()); }}>
      <label><span className="lbl">Network</span><select name="network" className="field">{networks.map((n) => <option key={n.key} value={n.key}>{n.name}</option>)}</select></label>
      <label><span className="lbl">From block</span><input name="from" type="number" min={0} required className="field" /></label>
      <label><span className="lbl">To block</span><input name="to" type="number" min={0} required className="field" /></label>
      <label><span className="lbl">Read one of every</span><input name="step" type="number" min={1} defaultValue={1} required className="field" /></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "Creating…" : "Start scan"}</button>
      {error && <p role="alert" className="col-span-full text-sm text-bad">{error}</p>}
    </form>
  );
}
