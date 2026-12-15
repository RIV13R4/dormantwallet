import Link from "next/link";
import { ActionButton, Refresh } from "@/components/actions";
import { Empty, Meter, PageHead, Panel, State } from "@/components/ui";
import { ago, int } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { databaseHealth, networks, scans, workers } from "@/server/services/overview";
import { NewScan } from "./new-scan";
export const metadata = { title: "Scan Operations" };
const WORDS: Record<string, string> = { blocks: "blocks read", newWallets: "new addresses", checked: "balances read", positive: "with funds", analysed: "analysed", failed: "failed", reviewed: "reviewed", changed: "changed", behind: "blocks behind", revalued: "revalued", networks: "networks", pending: "waiting", job: "scan", moved: "moved", oldestHours: "hours since the oldest check", alerts: "alerts deleted", scores: "old scores deleted", audits: "audit records deleted", usage: "usage records deleted", sessions: "expired sessions deleted" };
const describe = (r: Record<string, string | number> | null) => !r ? "Has not run yet" : Object.entries(r).map(([k, v]) => (k === "skipped" || k === "stopped" ? `Idle: ${v}` : k === "waiting" ? `Waiting: ${v}` : k === "error" ? `Failed: ${v}` : k === "job" ? `scan ${v}` : `${typeof v === "number" ? int(v) : v} ${WORDS[k] ?? k}`)).join(", ");
export default async function Page() {
  const [list, work, nets, health, user] = await Promise.all([scans(), workers(), networks(), databaseHealth(), currentUser()]);
  const on = nets.filter((n) => n.implemented && n.enabled);
  const admin = user?.role === "ADMIN";
  return (
    <>
      <Refresh seconds={10} />
      <PageHead title="Scan Operations" text="Historical scans sample the whole chain first and then fill the gaps. Each one resumes exactly where it stopped." />
      {!work.alive && <p role="alert" className="panel mb-4 border-[#63302b] px-4 py-3">The workers are not running. Nothing will be read until the service dormantwallet-worker starts.</p>}
      <div className="space-y-4">
        <Panel title="Scans" flush>{list.length ? <table className="tbl"><thead><tr><th>Scan</th><th>State</th><th className="min-w-44">Progress</th><th>Blocks</th><th className="num">Addresses seen</th><th className="num">New</th><th className="num">Errors</th>{admin && <th>Actions</th>}</tr></thead><tbody>{list.map((j) => { const pct = j.blocksTotal ? (100 * j.blocksDone) / j.blocksTotal : 100; return (
          <tr key={j.id}><td><b className="font-medium">{j.network.name}</b> <span className="text-mute">#{j.id}</span><span className="block text-xs text-mute">{j.automatic ? "Automatic" : "Manual"}, {ago(j.createdAt)}</span></td><td><State value={j.status} /></td>
            <td><p className="mb-1 text-xs text-soft">{pct.toFixed(1)}% · {int(j.blocksDone)} of {int(j.blocksTotal)}</p><Meter value={pct} label={`Scan ${j.id}`} /></td><td className="text-xs text-soft">{int(j.fromHeight)} to {int(j.toHeight)}<span className="block text-mute">{j.step === 1 ? "every block" : `1 of every ${int(j.step)}`}</span></td>
            <td className="num">{int(j.addresses)}</td><td className="num">{int(j.newWallets)}</td><td className="num" title={j.lastError ?? undefined}>{int(j.failures)}</td>
            {admin && <td><span className="flex gap-2">{j.status === "RUNNING" && <ActionButton method="PATCH" url={`/api/scans/${j.id}`} body={{ action: "pause" }}>Pause</ActionButton>}{["PAUSED", "FAILED"].includes(j.status) && <ActionButton method="PATCH" url={`/api/scans/${j.id}`} body={{ action: "resume" }}>Resume</ActionButton>}{["RUNNING", "PAUSED", "FAILED"].includes(j.status) && !j.automatic && <ActionButton method="PATCH" url={`/api/scans/${j.id}`} body={{ action: "cancel" }}>Cancel</ActionButton>}</span></td>}</tr>); })}</tbody></table> : <Empty>No scan yet. The first one starts by itself.</Empty>}</Panel>
        {admin && <Panel title="New scan" aside={on.map((n) => `${n.name}: ${int(n.tipHeight)}`).join(" · ")}><NewScan networks={on} /></Panel>}
        <Panel title="Workers" flush aside={work.alive ? <State value="OK" text="Process alive" /> : <State value="FAILED" text="Stopped" />}><table className="tbl"><thead><tr><th>Worker</th><th>Network</th><th>Last run</th><th className="num">Took</th><th>Result</th></tr></thead><tbody>{work.runs.flatMap((w) => w.last.filter((l) => !l.network || on.some((n) => n.key === l.network)).map((l, i, shown) => (
          <tr key={w.name + l.network}>{i === 0 && <td rowSpan={shown.length} className="align-top"><b className="font-medium">{w.title}</b><span className="block text-xs text-mute">{w.purpose}</span></td>}<td>{nets.find((n) => n.key === l.network)?.name ?? "All"}</td><td className="whitespace-nowrap">{ago(l.at)}</td><td className="num">{l.ms === null ? "–" : `${(l.ms / 1000).toFixed(1)} s`}</td><td className={l.at && !l.ok ? "text-bad" : "text-soft"}>{describe(l.result)}</td></tr>)))}</tbody></table></Panel>
        <Panel title="Queues and database" aside={admin && <Link href="/settings/system" className="hover:text-acid">Queues, logs and database health</Link>}><dl className="grid grid-cols-2 gap-4 md:grid-cols-5">{([["Balances waiting", int(health.balances)], ["Histories waiting", int(health.history)], ["Database size", health.size], ["Wallet table", health.wallets], ["Connections", int(health.connections)]] as const).map(([k, v]) => <div key={k}><dt className="text-xs text-mute">{k}</dt><dd className="text-xl font-semibold">{v}</dd></div>)}</dl></Panel>
      </div>
    </>
  );
}
