"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "./actions";
import { ECDSA_NETWORKS } from "@/server/ecdsa/types";

export function EcdsaStart() {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [network, setNetwork] = useState<string>(ECDSA_NETWORKS[0]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!address.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await send<{ id: number }>("POST", "/api/ecdsa", { network, address: address.trim(), title: title.trim() });
      router.push(`/ecdsa/${res.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const NETWORK_LABELS: Record<string, string> = { bitcoin: "Bitcoin", ethereum: "Ethereum", litecoin: "Litecoin" };

  return (
    <form onSubmit={submit} className="panel space-y-4 p-4">
      <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto]">
        <select
          value={network}
          onChange={(e) => setNetwork(e.target.value)}
          className="input w-36"
          disabled={busy}
        >
          {ECDSA_NETWORKS.map((n) => (
            <option key={n} value={n}>{NETWORK_LABELS[n] ?? n}</option>
          ))}
        </select>
        <input
          className="input min-w-0"
          placeholder="Address to analyse…"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          disabled={busy}
          spellCheck={false}
          autoComplete="off"
        />
        <button type="submit" className="btn-primary px-5" disabled={busy || !address.trim()}>
          {busy ? "Starting…" : "Analyse"}
        </button>
      </div>
      <input
        className="input w-full text-sm"
        placeholder="Optional title for this investigation"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        disabled={busy}
        maxLength={80}
      />
      {error && <p className="text-sm text-[#e06060]">{error}</p>}
      <p className="text-xs text-mute">
        Only outgoing transactions are read — those signed by this address. Up to 1,000 transactions.
        Bitcoin and Litecoin use mempool.space / litecoinspace.org. Ethereum uses Blockscout and a public RPC.
      </p>
    </form>
  );
}
