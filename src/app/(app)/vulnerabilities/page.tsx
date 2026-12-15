import Link from "next/link";
import { ActionButton } from "@/components/actions";
import { Filters, Pages, published, ReviewState, Severity, Sources } from "@/components/intel-ui";
import { Empty, PageHead, Panel } from "@/components/ui";
import type { Search } from "@/components/wallet-browser";
import { day, int } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { listVulnerabilities, sourceStates, vulnerabilityQuery } from "@/server/intelligence/records";
import { VULN_CATEGORIES } from "@/server/intelligence/sources";

export const metadata = { title: "Vulnerability Intelligence" };
const PATH = "/vulnerabilities";
export default async function Page({ searchParams }: { searchParams: Search }) {
  const f = vulnerabilityQuery.parse(await searchParams);
  const [user, r, sources] = await Promise.all([currentUser(), listVulnerabilities(f), sourceStates()]);
  const { page, ...value } = f;
  return (
    <>
      <PageHead title="Vulnerability Intelligence" text="Published weaknesses of wallet software, key generation and signature libraries. They are about programs: none of them says anything about a particular wallet.">
        <Link href="/intelligence/report" className="btn">Report</Link>{user?.role === "ADMIN" && <><ActionButton url="/api/vulnerabilities/sync" done="Queued. It takes a few minutes.">Update now</ActionButton><Link href="/vulnerabilities/new" className="btn">Add finding</Link></>}
      </PageHead>
      <Filters path={PATH} value={value} sources={sources.filter((s) => s.key !== "hibp")} selects={[{ name: "severity", label: "Severity", options: { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low" } }, { name: "category", label: "Subject", options: VULN_CATEGORIES }]} />
      <Panel title={`${int(r.total)} findings`} flush>{r.items.length ? <table className="tbl"><thead><tr><th>Published</th><th>Finding</th><th>Software</th><th>Severity</th><th>Subject</th><th>Source</th><th>Review</th></tr></thead><tbody>{r.items.map((v) => (
        <tr key={v.id}><td className="whitespace-nowrap">{day(v.publishedAt)}</td><td className="min-w-72"><Link href={`${PATH}/${v.id}`} className="font-medium hover:text-acid">{v.title}</Link><span className="block font-mono text-xs text-mute">{published(v.identifier)}</span></td><td className="max-w-56 break-words text-soft">{v.affectedSoftware}</td><td><Severity value={v.severity} cvss={v.cvss?.toFixed(1)} /></td><td className="whitespace-nowrap">{VULN_CATEGORIES[v.category as keyof typeof VULN_CATEGORIES] ?? v.category}</td><td className="text-soft">{v.source.name}</td><td><ReviewState value={v.status} /></td></tr>))}</tbody></table>
        : <Empty>{sources.some((s) => s.key !== "hibp" && s.lastSyncAt) ? "No finding matches these filters." : "The sources have not been read yet. The first reading happens on its own and takes a few minutes."}</Empty>}</Panel>
      <Pages path={PATH} value={value} total={r.total} page={page} size={r.size} />
      <Sources items={sources} of="vulnerabilities" />
    </>
  );
}
