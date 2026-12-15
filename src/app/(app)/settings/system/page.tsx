import { ActionButton, Refresh } from "@/components/actions";
import { Empty, Meter, PageHead, Panel, State } from "@/components/ui";
import { ago, int, stamp } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { databaseDetail, queues, workerProcess } from "@/server/services/overview";
import { Tabs } from "../tabs";
export const metadata = { title: "Queues and health" };
const MB = 1024 * 1024;
const big = (bytes: number) => (bytes >= 1024 * MB ? `${(bytes / 1024 / MB).toFixed(1)} GB` : `${int(Math.round(bytes / MB))} MB`);
/** Tables big enough for reading them whole to hurt, and read whole often. */
const HEAVY = { rows: 50_000, scans: 1000 };
export default async function Page() {
  const user = await currentUser();
  if (user?.role !== "ADMIN") return <PageHead title="Queues and health" text="Only an administrator can see this page." />;
  const [list, p, d] = await Promise.all([queues(), workerProcess(), databaseDetail()]);
  const heavy = d.tables.filter((t) => t.rows > HEAVY.rows && t.seqScans > HEAVY.scans && t.seqRows > t.rows / 4);
  const late = !d.backup || Date.now() - new Date(d.backup.at).getTime() > 2 * 86_400_000;
  const Figure = ({ name, value, note, of }: { name: string; value: string; note?: string; of?: number }) => <div><dt className="text-xs text-mute">{name}</dt><dd><span className="text-xl font-semibold">{value}</span>{of !== undefined && <span className="mt-1 block"><Meter value={of} label={name} /></span>}{note && <span className="mt-1 block text-xs text-soft">{note}</span>}</dd></div>;
  return (
    <>
      <Refresh seconds={15} />
      <PageHead title="Queues and health" />
      <Tabs here="/settings/system" />
      <div className="space-y-4">
        <Panel title="Worker process" aside={p ? <State value="OK" text="Alive" /> : <State value="FAILED" text="Stopped" />}>{p ? <dl className="grid grid-cols-2 gap-5 md:grid-cols-5">
          <Figure name="Running since" value={ago(new Date(p.startedAt))} note={stamp(new Date(p.startedAt))} />
          <Figure name="Memory of the process" value={big(p.rss)} />
          <Figure name="JavaScript memory" value={big(p.heap)} of={(100 * p.heap) / p.heapLimit} note={`Limit ${big(p.heapLimit)}`} />
          <Figure name="CPU" value={`${p.cpuPercent}%`} note="100% is one whole core" />
          <Figure name="Load of the machine" value={p.load[0].toFixed(2)} of={(100 * p.load[0]) / p.cpus} note={`${p.cpus} cores · ${big(p.memFree)} free of ${big(p.memTotal)}`} />
        </dl> : <p className="text-soft">The service dormantwallet-worker has sent no signal in the last minute.</p>}</Panel>
        <Panel title="Queues" flush><table className="tbl"><thead><tr><th>Worker</th><th>State</th><th className="num">Running</th><th className="num">Waiting</th><th className="num">Scheduled</th><th className="num">Failed</th><th>Last failure</th><th>Actions</th></tr></thead><tbody>{list.map((q) => { const url = `/api/queues/${q.name}`; return (
          <tr key={q.name}><td className="font-medium">{q.title}</td><td><State value={q.paused ? "PAUSED" : "OK"} /></td><td className="num">{int(q.active)}</td><td className="num">{int(q.waiting)}</td><td className="num">{int(q.delayed)}</td><td className="num">{int(q.failed)}</td>
            <td className="max-w-80 text-xs text-soft">{q.lastError ? <>{ago(q.lastError.at)}: {q.lastError.message}</> : "–"}</td>
            <td><span className="flex flex-wrap gap-2"><ActionButton method="PATCH" url={url} body={{ action: q.paused ? "resume" : "pause" }}>{q.paused ? "Resume" : "Pause"}</ActionButton>{q.retryable > 0 && <ActionButton method="PATCH" url={url} body={{ action: "retry" }}>Retry failed</ActionButton>}{q.failed > 0 && <ActionButton method="PATCH" url={url} body={{ action: "clear" }}>Clear failed</ActionButton>}</span></td></tr>); })}</tbody></table>
          <p className="border-t border-line px-4 py-3 text-xs text-mute">Pausing lets the current run finish and stays until Resume, also after a restart. Pausing Transaction analysis also stops the checks asked for by hand. Scheduled runs that failed are not repeated: the next one continues from the same point. “Retry failed” repeats what a person asked for.</p></Panel>
        <Panel title="Database" aside={d.statsSince ? `Statistics since ${stamp(d.statsSince)}` : "Statistics since it was created"}>
          <dl className="grid grid-cols-2 gap-5 md:grid-cols-4">
            <Figure name="Size" value={d.size} /><Figure name="Connections" value={int(d.connections)} of={(100 * d.connections) / d.maxConnections} note={`The server allows ${int(d.maxConnections)}`} />
            <Figure name="Longest query now" value={`${int(d.oldestQuerySeconds)} s`} />
            <div><dt className="text-xs text-mute">Last backup</dt><dd>{d.backup ? <><State value={late ? "PAUSED" : "OK"} text={ago(d.backup.at)} /><span className="mt-1 block text-xs text-soft">{d.backup.file}, {big(d.backup.bytes)}</span></> : <State value="UNUSED" text="None recorded" />}{late && <span className="mt-1 block text-xs text-warn">There should be one every day. See docs/operations.md.</span>}</dd></div>
          </dl></Panel>
        <Panel title="Biggest tables" flush><table className="tbl"><thead><tr><th>Table</th><th className="num">Size</th><th className="num">Of it, indexes</th><th className="num">Rows, estimated</th><th className="num">Deleted rows waiting</th><th className="num">Read whole</th></tr></thead><tbody>{d.tables.map((t) => <tr key={t.name}><td className="font-medium">{t.name}</td><td className="num">{t.size}</td><td className="num">{t.indexes}</td><td className="num">{int(t.rows)}</td><td className="num">{int(t.dead)}</td><td className="num">{int(t.seqScans)} times</td></tr>)}</tbody></table>
          <p className="border-t border-line px-4 py-3 text-xs text-mute">{heavy.length ? `Often read whole: ${heavy.map((t) => t.name).join(", ")}. An index may be missing, although the totals of the overview also read whole tables on purpose.` : "No big table is often read whole."}</p></Panel>
        <Panel title="Indexes never used" flush>{d.unused.length ? <table className="tbl"><thead><tr><th>Index</th><th>Table</th><th className="num">Size</th></tr></thead><tbody>{d.unused.map((i) => <tr key={i.name}><td className="font-mono text-[13px]">{i.name}</td><td>{i.table}</td><td className="num">{i.size}</td></tr>)}</tbody></table> : <Empty>Every index over 1 MB has been used.</Empty>}
          <p className="border-t border-line px-4 py-3 text-xs text-mute">Only a hint: some serve filters that nobody has tried yet.</p></Panel>
      </div>
    </>
  );
}
