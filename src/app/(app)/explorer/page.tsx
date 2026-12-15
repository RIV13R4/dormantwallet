import Link from "next/link";
import { Lookup } from "@/components/actions";
import { Empty, PageHead, Panel } from "@/components/ui";
import { ago, clip, int, stamp } from "@/lib/format";
import { coverage, networks, recentBlocks } from "@/server/services/overview";
export const metadata = { title: "Blockchain Explorer" };
export default async function Page({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const { network } = await searchParams;
  const nets = (await networks()).filter((n) => n.implemented);
  const pick = nets.find((n) => n.key === network)?.key;
  const [blocks, cover] = await Promise.all([recentBlocks(pick), coverage()]);
  const years = [...new Set(cover.map((c) => c.year))].sort();
  return (
    <>
      <PageHead title="Blockchain Explorer" text="Analyse any public address, and see exactly which blocks the index is built on." />
      <Panel title="Look up an address" className="mb-4"><Lookup networks={nets} /></Panel>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Blocks read most recently" flush className="xl:col-span-2" aside={<span className="flex gap-3">{[undefined, ...nets.map((n) => n.key)].map((k) => <Link key={k ?? "all"} href={k ? `?network=${k}` : "/explorer"} className={k === pick ? "text-acid" : "hover:text-ink"}>{nets.find((n) => n.key === k)?.name ?? "All"}</Link>)}</span>}>
          {blocks.length ? <table className="tbl"><thead><tr><th>Block</th><th>Mined</th><th className="num">Transactions</th><th className="num">Addresses</th><th className="num">New</th><th className="num">Without address</th><th>Read</th></tr></thead>
            <tbody>{blocks.map((b) => <tr key={`${b.networkId}-${b.height}`}><td><b className="font-medium">{int(b.height)}</b> <span className="text-xs text-mute">{b.network.name}</span><span className="block font-mono text-xs text-mute" title={b.hash}>{clip(b.hash, 14, 6)}</span></td><td className="whitespace-nowrap">{stamp(b.time)}</td><td className="num">{int(b.txCount)}</td><td className="num">{int(b.addresses)}</td><td className="num">{int(b.newWallets)}</td><td className="num">{int(b.unaddressed)}</td><td className="text-xs whitespace-nowrap text-mute">{ago(b.scannedAt)}</td></tr>)}</tbody></table> : <Empty>No block has been read yet.</Empty>}
        </Panel>
        <Panel title="Blocks read by year" flush>
          <table className="tbl"><thead><tr><th>Year</th>{nets.map((n) => <th key={n.key} className="num">{n.name}</th>)}</tr></thead><tbody>{years.map((y) => <tr key={y}><td>{y}</td>{nets.map((n) => <td key={n.key} className="num">{int(cover.find((c) => c.year === y && c.network === n.key)?.blocks ?? 0)}</td>)}</tr>)}</tbody></table>
        </Panel>
      </div>
    </>
  );
}
