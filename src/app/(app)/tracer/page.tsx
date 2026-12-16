import Link from "next/link";
import { StartTrace } from "@/components/tracer-start";
import { Empty, PageHead, Panel } from "@/components/ui";
import { ago, clip } from "@/lib/format";
import { networkInfo } from "@/networks";
import { TRACEABLE } from "@/server/tracer/types";
import { listTraces } from "@/server/tracer/view";

export const metadata = { title: "Wallet Tracer" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const items = await listTraces();
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return (
    <>
      <PageHead title="Wallet Tracer" text="See which wallets an address has dealt with, follow the money back to where it came from, and read everything that was found." />
      <div className="space-y-4">
        <Panel title="Start an investigation">
          <StartTrace networks={TRACEABLE.map((k) => ({ key: k, name: networkInfo(k)!.name }))} network={one(q.network)} address={one(q.address)} />
          <p className="mt-3 text-xs text-mute">Only public transfers are read, at the pace of free sources: each address takes from a few seconds to two minutes. Polygon, BNB Chain and Dogecoin cannot be traced yet: no free source in use lists their transfers.</p>
        </Panel>
        <Panel title="Investigations" flush>{items.length ? <table className="tbl"><thead><tr><th>Investigation</th><th>Network</th><th className="num">Opened addresses</th><th>Started by</th><th>Last change</th><th>State</th></tr></thead><tbody>{items.map((t) => (
          <tr key={t.id}><td><Link href={`/tracer/${t.id}`} className="hover:text-acid">{t.title && <span className="block font-medium">{t.title}</span>}<span className="font-mono text-[13px]" title={t.address}>{clip(t.address)}</span></Link></td><td>{t.network.name}</td><td className="num">{new Set(t.opened).size}</td><td>{t.createdBy}</td><td className="whitespace-nowrap">{ago(t.updatedAt)}</td><td className="text-soft">{t.running ? "Following a trail" : t.error ? "Stopped with an error" : "Ready"}</td></tr>))}</tbody></table> : <Empty>No investigation yet. Type an address above, or press “Trace” on the page of a wallet.</Empty>}</Panel>
      </div>
    </>
  );
}
