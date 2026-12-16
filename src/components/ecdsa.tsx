"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { send } from "./actions";
import { ago, day, stamp } from "@/lib/format";
import type { EcdsaFinding, EcdsaResult, FindingSeverity } from "@/server/ecdsa/types";

type Analysis = {
  id: number;
  address: string;
  title: string;
  status: string;
  txCount: number | null;
  sigCount: number | null;
  error: string | null;
  viewedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  result: EcdsaResult | null;
  network: { key: string; name: string };
};

const SEVERITY_COLOR: Record<FindingSeverity, string> = {
  CRITICAL: "text-[#e06060] border-[#5a2020]",
  HIGH: "text-[#e09060] border-[#5a3820]",
  MEDIUM: "text-[#e0d060] border-[#4a3800]",
  LOW: "text-[#90b870] border-[#2a3f1a]",
  INFO: "text-mute border-line",
};

const SEVERITY_BADGE: Record<FindingSeverity, string> = {
  CRITICAL: "bg-[#5a2020] text-[#e06060]",
  HIGH: "bg-[#5a3820] text-[#e09060]",
  MEDIUM: "bg-[#4a3800] text-[#e0d060]",
  LOW: "bg-[#2a3f1a] text-[#90b870]",
  INFO: "bg-raised text-mute",
};

function FindingCard({ f }: { f: EcdsaFinding }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rounded-lg border p-4 ${SEVERITY_COLOR[f.severity]}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${SEVERITY_BADGE[f.severity]}`}>{f.severity}</span>
            <span className="font-medium text-ink text-sm">{f.title}</span>
          </div>
        </div>
        {f.txHashes.length > 0 && (
          <button type="button" onClick={() => setOpen(!open)} className="shrink-0 text-xs text-mute hover:text-ink">
            {f.txHashes.length} tx{f.txHashes.length > 1 ? "s" : ""} {open ? "▲" : "▼"}
          </button>
        )}
      </div>
      <p className="mt-2 text-sm text-soft leading-relaxed">{f.detail}</p>
      {open && f.txHashes.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-current pt-3 opacity-70">
          {f.txHashes.map((h) => (
            <li key={h} className="font-mono text-xs break-all">{h}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "PENDING") return <span className="rounded bg-raised px-2 py-0.5 text-xs text-mute">Pending</span>;
  if (status === "RUNNING") return <span className="rounded bg-[#1a2a10] px-2 py-0.5 text-xs text-acid animate-pulse">Running…</span>;
  if (status === "DONE") return <span className="rounded bg-[#1a2a10] px-2 py-0.5 text-xs text-acid">Done</span>;
  return <span className="rounded bg-[#3a1010] px-2 py-0.5 text-xs text-[#e06060]">Error</span>;
}

export function EcdsaResults({ initial }: { initial: Analysis }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (data.status === "PENDING" || data.status === "RUNNING") {
      intervalRef.current = setInterval(async () => {
        try {
          const updated = await send<Analysis>("GET", `/api/ecdsa/${data.id}`);
          setData(updated);
          if (updated.status !== "PENDING" && updated.status !== "RUNNING") {
            clearInterval(intervalRef.current!);
          }
        } catch { /* ignore */ }
      }, 3000);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [data.id, data.status]);

  async function handleDelete() {
    if (!confirm("Delete this analysis?")) return;
    await send("DELETE", `/api/ecdsa/${data.id}`);
    router.push("/ecdsa");
  }

  const result = data.result as EcdsaResult | null;
  const critical = result?.findings.filter((f) => f.severity === "CRITICAL") ?? [];
  const others = result?.findings.filter((f) => f.severity !== "CRITICAL") ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-mute">ECDSA Signature Analysis · {data.network.name}</p>
          <h1 className="mt-1 font-mono text-lg font-semibold text-ink break-all">{data.address}</h1>
          {data.title && <p className="mt-1 text-sm text-soft">{data.title}</p>}
          <p className="mt-1 text-xs text-mute">By {data.createdBy} · started {ago(data.createdAt)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <StatusBadge status={data.status} />
          <button type="button" onClick={handleDelete} className="btn px-3 py-1.5 text-xs">Delete</button>
        </div>
      </div>

      {/* Stats */}
      {data.status === "DONE" && result && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="panel px-4 py-3 text-center">
            <div className="text-2xl font-bold text-ink">{data.txCount ?? 0}</div>
            <div className="text-xs text-mute mt-0.5">Transactions read</div>
          </div>
          <div className="panel px-4 py-3 text-center">
            <div className="text-2xl font-bold text-ink">{data.sigCount ?? 0}</div>
            <div className="text-xs text-mute mt-0.5">Signatures found</div>
          </div>
          <div className="panel px-4 py-3 text-center">
            <div className={`text-2xl font-bold ${critical.length > 0 ? "text-[#e06060]" : "text-ink"}`}>{critical.length}</div>
            <div className="text-xs text-mute mt-0.5">Critical findings</div>
          </div>
          <div className="panel px-4 py-3 text-center">
            <div className="text-2xl font-bold text-ink">{result.findings.length}</div>
            <div className="text-xs text-mute mt-0.5">Total findings</div>
          </div>
        </div>
      )}

      {/* Running / Pending state */}
      {(data.status === "PENDING" || data.status === "RUNNING") && (
        <div className="panel flex items-center gap-3 px-4 py-6">
          <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-acid border-t-transparent" />
          <div>
            <p className="font-medium text-ink">{data.status === "PENDING" ? "Waiting for the worker…" : "Fetching transactions and analysing signatures…"}</p>
            <p className="text-sm text-mute">This may take a minute for addresses with many transactions. The page updates automatically.</p>
          </div>
        </div>
      )}

      {/* Error state */}
      {data.status === "ERROR" && (
        <div className="panel border-[#5a2020] px-4 py-4 text-sm text-[#e06060]">
          <p className="font-medium">Analysis failed</p>
          <p className="mt-1 text-soft">{data.error ?? "An error occurred."}</p>
        </div>
      )}

      {/* Results */}
      {data.status === "DONE" && result && (
        <div className="space-y-4">
          {result.partial && (
            <div className="panel border-[#4a3800] px-4 py-3 text-sm text-[#e0d060]">
              {result.note ?? "The transaction history is very long. Only the most recent transactions were analysed."}
            </div>
          )}

          {result.note && !result.partial && (
            <div className="panel px-4 py-3 text-sm text-mute">{result.note}</div>
          )}

          {result.findings.length === 0 ? (
            <div className="panel px-4 py-6 text-center">
              <p className="font-medium text-ink">No anomalies found</p>
              <p className="mt-1 text-sm text-mute">
                {result.sigCount === 0
                  ? "No ECDSA signatures were extractable from this address's transactions."
                  : `All ${result.sigCount} signatures look normal. No repeated nonces, weak values or high-s anomalies detected.`}
              </p>
            </div>
          ) : (
            <>
              {critical.length > 0 && (
                <section>
                  <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[#e06060]">Critical — immediate risk</h2>
                  <div className="space-y-3">
                    {critical.map((f, i) => <FindingCard key={i} f={f} />)}
                  </div>
                </section>
              )}
              {others.length > 0 && (
                <section>
                  {critical.length > 0 && <h2 className="mb-3 mt-4 text-sm font-semibold uppercase tracking-wide text-mute">Other findings</h2>}
                  <div className="space-y-3">
                    {others.map((f, i) => <FindingCard key={i} f={f} />)}
                  </div>
                </section>
              )}
            </>
          )}

          <div className="border-t border-line pt-4 text-xs text-mute space-y-1">
            <p>Signatures analysed from public blockchain data. These are leads, not proof of key compromise.</p>
            <p>ECDSA analysis completed {stamp(data.updatedAt)}.</p>
          </div>
        </div>
      )}
    </div>
  );
}

export function EcdsaList({ items }: { items: Array<Analysis & { result: null | EcdsaResult }> }) {
  const router = useRouter();
  const [now] = useState(() => Date.now());

  if (items.length === 0) {
    return <p className="text-sm text-mute">No analyses yet. Start one with the form above.</p>;
  }

  return (
    <ul className="space-y-2">
      {items.map((a) => {
        const result = a.result as EcdsaResult | null;
        const critical = result?.findings.filter((f) => f.severity === "CRITICAL").length ?? 0;
        const isNew = a.status === "DONE" && !a.viewedAt;
        return (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => router.push(`/ecdsa/${a.id}`)}
              className="panel w-full text-left px-4 py-3 hover:bg-raised transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm text-ink break-all">{a.address.length > 30 ? `${a.address.slice(0, 14)}…${a.address.slice(-10)}` : a.address}</span>
                    {isNew && <span className="rounded bg-acid px-1.5 py-0.5 text-[10px] font-semibold text-[#10160a] uppercase">New</span>}
                    {critical > 0 && <span className="rounded bg-[#5a2020] px-1.5 py-0.5 text-[10px] font-semibold text-[#e06060]">{critical} critical</span>}
                  </div>
                  {a.title && <p className="text-sm text-soft mt-0.5">{a.title}</p>}
                  <p className="text-xs text-mute mt-1">{a.network.name} · {ago(a.updatedAt, now)}</p>
                </div>
                <StatusBadge status={a.status} />
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
