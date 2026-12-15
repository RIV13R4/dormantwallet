import { z } from "zod";
import Link from "next/link";
import { Refresh } from "@/components/actions";
import { Empty, PageHead, Panel, State } from "@/components/ui";
import { int } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { workerLogs } from "@/server/services/overview";
import { Tabs } from "../tabs";
export const metadata = { title: "Logs" };
const query = z.object({ level: z.enum(["warn", "error", "fatal"]).optional().catch(undefined), q: z.string().max(100).catch("") });
const LEVEL = { warn: ["PAUSED", "Warning"], error: ["FAILED", "Error"], fatal: ["FAILED", "Stopped"] } as const;
const SHOWN = 200;
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (user?.role !== "ADMIN") return <PageHead title="Logs" text="Only an administrator can see this page." />;
  const f = query.parse(await searchParams);
  const lines = await workerLogs(f.level, f.q);
  return (
    <>
      <Refresh seconds={30} />
      <PageHead title="Logs" text="The last 500 warnings and errors of the workers. Keys, passwords and the paths of addresses are removed before they are stored." />
      <Tabs here="/settings/logs" />
      <form action="/settings/logs" className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
        <label className="w-40"><span className="lbl">Level</span><select name="level" defaultValue={f.level ?? ""} className="field"><option value="">All</option>{Object.entries(LEVEL).map(([k, [, name]]) => <option key={k} value={k}>{name}</option>)}</select></label>
        <label className="min-w-60 flex-1"><span className="lbl">Text</span><input name="q" defaultValue={f.q} className="field" /></label>
        <button className="btn btn-main">Apply filters</button><Link href="/settings/logs" className="btn">Reset</Link>
      </form>
      <Panel flush>{lines.length ? <table className="tbl"><thead><tr><th>When</th><th>Level</th><th>What happened</th></tr></thead><tbody>{lines.slice(0, SHOWN).map((l, i) => <tr key={i}><td className="align-top whitespace-nowrap">{new Date(l.at).toISOString().slice(0, 19).replace("T", " ")} UTC</td><td className="align-top"><State value={LEVEL[l.level][0]} text={LEVEL[l.level][1]} /></td><td><span className="font-medium">{l.message}</span><span className="block font-mono text-xs break-all text-soft">{l.detail}</span></td></tr>)}</tbody></table> : <Empty>{f.level || f.q ? "No line matches." : "No warnings or errors kept."}</Empty>}
        {lines.length > SHOWN && <p className="border-t border-line px-4 py-3 text-xs text-mute">Showing the newest {SHOWN} of {int(lines.length)}.</p>}</Panel>
      <p className="mt-3 text-xs text-mute">The complete log is on the server: journalctl -u dormantwallet-worker</p>
    </>
  );
}
