"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

export async function send<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.error?.message ?? "The server did not answer correctly.");
  return data as T;
}

export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await fn(); router.refresh(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  };
  return { busy, error, run, router };
}

export function ActionButton({ method = "POST", url, body, children, done, className = "btn" }: { method?: string; url: string; body?: unknown; children: ReactNode; done?: string; className?: string }) {
  const { busy, error, run } = useAction();
  const [ok, setOk] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={className} disabled={busy} onClick={async () => setOk(await run(() => send(method, url, body)))}>{busy ? "Working…" : children}</button>
      <span role="status" className={`text-xs ${error ? "text-bad" : "text-soft"}`}>{error || (ok && done)}</span>
    </span>
  );
}

/** Reloads the server data while the tab is visible. */
export function Refresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

export function Copy({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="text-xs text-mute hover:text-acid" onClick={async () => { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? "Copied" : "Copy"}</button>;
}

export function Lookup({ networks }: { networks: { key: string; name: string }[] }) {
  const { busy, error, run, router } = useAction();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      void run(async () => { const r = await send<{ id: string }>("POST", "/api/wallets", { network: f.get("network"), address: f.get("address") }); router.push(`/wallets/${r.id}`); });
    }}>
      <label className="w-36"><span className="lbl">Network</span><select name="network" className="field">{networks.map((n) => <option key={n.key} value={n.key}>{n.name}</option>)}</select></label>
      <label className="min-w-64 flex-1"><span className="lbl">Public address</span><input name="address" required autoComplete="off" spellCheck={false} className="field font-mono" placeholder="1A1z…, bc1q… or 0x…" /></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "Opening…" : "Analyse address"}</button>
      {error && <p role="alert" className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}
