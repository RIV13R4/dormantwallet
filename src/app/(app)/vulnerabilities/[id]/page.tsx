import Link from "next/link";
import { notFound } from "next/navigation";
import { RecordForm, ReviewForm } from "@/components/intel-forms";
import { LinkedWallets, Out, published, ReviewState, Severity, Stated } from "@/components/intel-ui";
import { Fact, PageHead, Panel } from "@/components/ui";
import { day, stamp } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { getVulnerability } from "@/server/intelligence/records";
import { VULN_CATEGORIES } from "@/server/intelligence/sources";

export const metadata = { title: "Finding" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const [v, user] = await Promise.all([getVulnerability((await params).id), currentUser()]);
  if (!v) notFound();
  const admin = user?.role === "ADMIN", own = v.source.key === "manual", cvss = v.cvss?.toFixed(1) ?? null;
  return (
    <>
      <p className="mb-2 text-sm text-mute"><Link href="/vulnerabilities" className="hover:text-acid">Vulnerability Intelligence</Link> / {published(v.identifier)}</p>
      <PageHead title={v.title}><Out href={v.evidenceUrl}>Open the source</Out></PageHead>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Panel title="Description" aside={own ? "Written by an administrator" : "As published"}><p className="break-words whitespace-pre-wrap text-soft">{v.description}</p></Panel>
          {v.references.length > 0 && <Panel title="Other links"><ul className="space-y-1 text-sm">{v.references.map((r) => <li key={r} className="break-all"><Out href={r}>{r}</Out></li>)}</ul></Panel>}
          {admin && own && <Panel title="Edit"><RecordForm kind="vulnerability" id={v.id} value={{ identifier: v.identifier, title: v.title, description: v.description, affectedSoftware: v.affectedSoftware, affectedVersions: v.affectedVersions, fixedIn: v.fixedIn, severity: v.severity, cvss, category: v.category, publishedAt: v.publishedAt.toISOString().slice(0, 10), evidenceUrl: v.evidenceUrl, confidence: v.confidence }} /></Panel>}
        </div>
        <div className="min-w-0 space-y-4">
          <Panel title="Facts"><dl className="space-y-3">
            <Fact label="Severity"><Severity value={v.severity} cvss={cvss} />{v.severity?.includes("(") && <span className="ml-2 text-xs text-mute">{v.severity.slice(v.severity.indexOf("("))}</span>}</Fact>
            <Fact label="Affected software">{v.affectedSoftware}</Fact><Fact label="Affected versions"><Stated>{v.affectedVersions}</Stated></Fact><Fact label="Fixed in"><Stated>{v.fixedIn}</Stated></Fact>
            <Fact label="Published">{day(v.publishedAt)}</Fact><Fact label="Changed at the source">{v.modifiedAt ? day(v.modifiedAt) : <Stated>{null}</Stated>}</Fact><Fact label="Subject">{VULN_CATEGORIES[v.category as keyof typeof VULN_CATEGORIES] ?? v.category}<span className="block text-xs text-mute">Assigned by this system</span></Fact>
            <Fact label="Main source">{v.source.url ? <Out href={v.source.url}>{v.source.name}</Out> : v.source.name}{!own && <span className="block text-xs text-mute">What it does not say is completed from the other links</span>}</Fact></dl></Panel>
          <Panel title="Review">{admin ? <ReviewForm url={`/api/vulnerabilities/${v.id}`} value={{ status: v.status, confidence: v.confidence, reviewNote: v.reviewNote }} /> : <><ReviewState value={v.status} /><p className="mt-2 whitespace-pre-wrap text-soft">{v.reviewNote}</p></>}<p className="mt-3 text-xs text-mute">Record changed on {stamp(v.updatedAt)}. Updating from the sources never changes the review.</p></Panel>
          <LinkedWallets items={v.assessments} />
        </div>
      </div>
    </>
  );
}
