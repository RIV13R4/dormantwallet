import { ActionButton } from "@/components/actions";
import { PageHead, Panel, State } from "@/components/ui";
import { networkInfo } from "@/networks";
import { ago, int, stamp } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { networks, providers } from "@/server/services/overview";
import { WORKER_NAMES, WORKERS } from "@/server/queues";
import { getSettings } from "@/server/settings";
import { AlertsForm, ProviderForm, RetentionForm, SettingsForm, WorkersForm } from "./forms";
import { Tabs } from "./tabs";
export const metadata = { title: "Settings" };
export default async function Page() {
  const user = await currentUser();
  if (user?.role !== "ADMIN") return <PageHead title="Settings" text="Only an administrator can see this page." />;
  const [s, prov, nets, log] = await Promise.all([getSettings(), providers(), networks(), db.auditLog.findMany({ orderBy: { at: "desc" }, take: 25, include: { user: { select: { username: true } } } })]);
  const built = nets.filter((n) => n.implemented).length;
  const workers = WORKER_NAMES.map((name) => { const w = WORKERS[name]; return { name, title: w.title, seconds: s.every[name] ?? w.everyMs / 1000, normal: w.everyMs / 1000, min: w.minMs / 1000, max: w.maxMs / 1000, slots: s.concurrency[name] ?? null, normalSlots: (w.perNetwork ? built : 1) + 1 }; });
  const keys = [["Your Ethereum node", "ETH_RPC_URL", !!env().ETH_RPC_URL], ["CoinGecko", "COINGECKO_API_KEY", !!env().COINGECKO_API_KEY]] as const;
  return (
    <>
      <PageHead title="Settings" />
      <Tabs here="/settings" />
      <div className="space-y-4">
        <Panel title="Index and classification"><SettingsForm value={s} /></Panel>
        <Panel title="Alerts"><AlertsForm value={s} /></Panel>
        <Panel title="Scanning frequency"><WorkersForm rows={workers} /></Panel>
        <Panel title="Data retention"><RetentionForm value={s.retention} /></Panel>
        <Panel title="Networks" flush><table className="tbl"><tbody>{nets.map((n) => <tr key={n.key}><td className="font-medium">{n.name}<span className="block text-xs font-normal text-mute">{networkInfo(n.key)?.followsBlocks ? "Movements noticed in new blocks" : "Movements noticed by rechecking balances in turns"}</span></td><td>{n.implemented ? <State value={n.enabled ? "OK" : "OFF"} text={n.enabled ? "Monitored" : "Off"} /> : <State value="OFF" text="No adapter yet" />}</td><td className="text-right">{n.implemented && <ActionButton method="PATCH" url={`/api/networks/${n.key}`} body={{ enabled: !n.enabled }}>{n.enabled ? "Turn off" : "Turn on"}</ActionButton>}</td></tr>)}</tbody></table></Panel>
        <Panel title="Data sources" flush aside="Milliseconds between requests · requests a day"><table className="tbl"><thead><tr><th>Source</th><th>State</th><th className="num">Today</th><th className="num">Refused</th><th className="num">Answer time</th><th>Pace</th></tr></thead><tbody>{prov.map((p) => <tr key={p.key}><td className="max-w-md min-w-64"><b className="font-medium">{p.name}</b><span className="block text-xs text-soft">{p.purpose}</span><span className="block text-xs text-mute">{p.limitations}</span></td><td><State value={p.state} />{p.lastError && <span className="block max-w-48 truncate text-xs text-mute" title={p.lastError}>{ago(p.lastErrorAt)}: {p.lastError}</span>}</td><td className="num">{int(p.requests)}</td><td className="num">{int(p.rateLimited)}</td><td className="num">{p.avgMs === null ? "–" : `${int(p.avgMs)} ms`}</td><td><ProviderForm p={p} /></td></tr>)}</tbody></table></Panel>
        <Panel title="Keys"><p className="mb-3 text-soft">Keys live in the server&apos;s environment file and never reach the browser. None is required.</p><ul className="space-y-1.5">{keys.map(([name, variable, set]) => <li key={variable} className="flex flex-wrap gap-x-3"><State value={set ? "OK" : "OFF"} text={`${name}: ${set ? "configured" : "not configured"}`} /><code className="text-xs text-mute">{variable}</code></li>)}</ul></Panel>
        <Panel title="Audit log" flush><table className="tbl"><tbody>{log.map((l) => <tr key={l.id.toString()}><td className="whitespace-nowrap">{stamp(l.at)}</td><td>{l.user?.username ?? "–"}</td><td className="font-medium">{l.action}</td><td className="max-w-md truncate font-mono text-xs text-mute">{l.detail ? JSON.stringify(l.detail) : ""}</td><td className="text-xs text-mute">{l.ip}</td></tr>)}</tbody></table></Panel>
      </div>
    </>
  );
}
