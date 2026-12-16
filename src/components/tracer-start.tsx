"use client";
import { send, useAction } from "./actions";

export function StartTrace({ networks, network, address }: { networks: { key: string; name: string }[]; network: string; address: string }) {
  const { busy, error, run, router } = useAction();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      void run(async () => { const r = await send<{ id: number }>("POST", "/api/traces", { network: f.get("network"), address: String(f.get("address")).trim(), hops: Number(f.get("hops")) }); router.push(`/tracer/${r.id}`); });
    }}>
      <label className="w-36"><span className="lbl">Network</span><select name="network" className="field" defaultValue={network || undefined}>{networks.map((n) => <option key={n.key} value={n.key}>{n.name}</option>)}</select></label>
      <label className="min-w-64 flex-1"><span className="lbl">Public address</span><input name="address" required autoComplete="off" spellCheck={false} className="field font-mono" defaultValue={address} placeholder="1A1z…, bc1q… or 0x…" /></label>
      <label className="w-52"><span className="lbl">Look for the source</span><select name="hops" className="field" defaultValue="2"><option value="0">Only this address</option><option value="1">1 step back</option><option value="2">2 steps back</option><option value="3">3 steps back (slow)</option></select></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "Starting…" : "Trace"}</button>
      {error && <p role="alert" className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}
