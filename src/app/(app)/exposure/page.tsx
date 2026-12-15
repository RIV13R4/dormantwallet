import Link from "next/link";
import { ActionButton } from "@/components/actions";
import { Filters, Pages, ReviewState, Sources, Stated } from "@/components/intel-ui";
import { Empty, PageHead, Panel } from "@/components/ui";
import type { Search } from "@/components/wallet-browser";
import { day, int } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { incidentQuery, listIncidents, sourceStates } from "@/server/intelligence/records";
import { INCIDENT_CATEGORIES } from "@/server/intelligence/sources";

export const metadata = { title: "Exposure Intelligence" };
const PATH = "/exposure";
export default async function Page({ searchParams }: { searchParams: Search }) {
  const f = incidentQuery.parse(await searchParams);
  const [user, r, sources] = await Promise.all([currentUser(), listIncidents(f), sourceStates()]);
  const { page, ...value } = f;
  return (
    <>
      <PageHead title="Exposure Intelligence" text="Publicly documented incidents at cryptocurrency companies, services and wallet software. Only what happened: leaked data is never read, stored or linked, and is never compared with addresses.">
        <Link href="/intelligence/report" className="btn">Report</Link>{user?.role === "ADMIN" && <><ActionButton url="/api/vulnerabilities/sync" done="Queued. It takes a few minutes.">Update now</ActionButton><Link href="/exposure/new" className="btn">Add incident</Link></>}
      </PageHead>
      <Filters path={PATH} value={value} sources={sources.filter((s) => s.key === "hibp" || s.key === "manual")} selects={[{ name: "category", label: "Kind", options: INCIDENT_CATEGORIES }]} />
      <Panel title={`${int(r.total)} incidents`} flush>{r.items.length ? <table className="tbl"><thead><tr><th>Date</th><th>Incident</th><th>Kind</th><th>Impact</th><th>Source</th><th>Review</th></tr></thead><tbody>{r.items.map((i) => (
        <tr key={i.id}><td className="whitespace-nowrap">{day(i.publishedAt)}</td><td className="min-w-56"><Link href={`${PATH}/${i.id}`} className="font-medium hover:text-acid">{i.name}</Link></td><td className="whitespace-nowrap">{INCIDENT_CATEGORIES[i.category as keyof typeof INCIDENT_CATEGORIES] ?? i.category}</td><td className="max-w-md text-soft"><Stated>{i.impact}</Stated></td><td className="text-soft">{i.source?.name ?? "Entered by an administrator"}</td><td><ReviewState value={i.status} /></td></tr>))}</tbody></table>
        : <Empty>{sources.some((s) => s.key === "hibp" && s.lastSyncAt) ? "No incident matches these filters." : "The source has not been read yet. The first reading happens on its own."}</Empty>}</Panel>
      <Pages path={PATH} value={value} total={r.total} page={page} size={r.size} />
      <Sources items={sources} of="incidents" />
      <p className="mt-3 text-xs text-mute">The automatic source only covers data breaches that became public. Losses of funds and other incidents are added by hand, with their public source.</p>
    </>
  );
}
