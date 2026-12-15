import Link from "next/link";
import { notFound } from "next/navigation";
import { RecordForm, ReviewForm } from "@/components/intel-forms";
import { LinkedWallets, Out, ReviewState, Stated } from "@/components/intel-ui";
import { Fact, PageHead, Panel } from "@/components/ui";
import { day, stamp } from "@/lib/format";
import { currentUser } from "@/server/auth";
import { getIncident } from "@/server/intelligence/records";
import { INCIDENT_CATEGORIES } from "@/server/intelligence/sources";

export const metadata = { title: "Incident" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const [i, user] = await Promise.all([getIncident((await params).id), currentUser()]);
  if (!i) notFound();
  const admin = user?.role === "ADMIN", own = !i.source || i.source.key === "manual";
  return (
    <>
      <p className="mb-2 text-sm text-mute"><Link href="/exposure" className="hover:text-acid">Exposure Intelligence</Link> / Incident</p>
      <PageHead title={i.name}><Out href={i.sourceUrl}>Open the source</Out></PageHead>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Panel title="What happened" aside={own ? "Written by an administrator" : "As published"}><p className="break-words whitespace-pre-wrap text-soft">{i.description}</p></Panel>
          <Panel title="Impact"><p className="text-soft"><Stated>{i.impact}</Stated></p></Panel><Panel title="Remedy"><p className="text-soft"><Stated>{i.remediation}</Stated></p></Panel>
          {i.references.length > 0 && <Panel title="Notice of the affected organisation"><ul className="space-y-1 text-sm">{i.references.map((r) => <li key={r} className="break-all"><Out href={r}>{r}</Out></li>)}</ul></Panel>}
          {admin && own && <Panel title="Edit"><RecordForm kind="incident" id={i.id} value={{ name: i.name, organisation: i.organisation, technology: i.technology, description: i.description, impact: i.impact, remediation: i.remediation, category: i.category, publishedAt: i.publishedAt.toISOString().slice(0, 10), sourceUrl: i.sourceUrl, confidence: i.confidence }} /></Panel>}
        </div>
        <div className="min-w-0 space-y-4">
          <Panel title="Facts"><dl className="space-y-3"><Fact label="Organisation or software">{i.organisation}</Fact><Fact label="Affected technology"><Stated>{i.technology}</Stated></Fact><Fact label="Date given by the source">{day(i.publishedAt)}</Fact><Fact label="Kind">{INCIDENT_CATEGORIES[i.category as keyof typeof INCIDENT_CATEGORIES] ?? i.category}</Fact>
            <Fact label="Source">{i.source?.url ? <Out href={i.source.url}>{i.source.name}</Out> : i.source?.name ?? "Entered by an administrator"}{i.source?.note && <span className="block text-xs text-mute">{i.source.note}</span>}</Fact></dl></Panel>
          <Panel title="Review">{admin ? <ReviewForm url={`/api/incidents/${i.id}`} value={{ status: i.status, confidence: i.confidence, reviewNote: i.reviewNote }} /> : <><ReviewState value={i.status} /><p className="mt-2 whitespace-pre-wrap text-soft">{i.reviewNote}</p></>}<p className="mt-3 text-xs text-mute">Record changed on {stamp(i.updatedAt)}. Updating from the source never changes the review.</p></Panel>
          <LinkedWallets items={i.assessments} />
        </div>
      </div>
    </>
  );
}
