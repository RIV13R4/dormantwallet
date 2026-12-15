import Link from "next/link";
import { ReportView } from "@/components/intel-ui";
import { libraryReport, period } from "@/server/intelligence/reports";

export const metadata = { title: "Security intelligence report" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const one = (k: string) => { const v = raw[k]; return typeof v === "string" ? v : ""; };
  const p = period({ from: one("from"), to: one("to") });
  const iso = (d?: Date) => d?.toISOString().slice(0, 10) ?? "";
  const r = await libraryReport(p);
  return (
    <ReportView report={r} files={`/api/reports/library?${new URLSearchParams({ from: iso(p.from), to: iso(p.to) })}`}>
      <form action="/intelligence/report" className="panel no-print mb-4 flex flex-wrap items-end gap-3 p-4">
        <label><span className="lbl">Published from</span><input name="from" type="date" defaultValue={iso(p.from)} className="field" /></label><label><span className="lbl">To</span><input name="to" type="date" defaultValue={iso(p.to)} className="field" /></label>
        <button className="btn">Change period</button><Link href="/intelligence/report" className="btn">Whole library</Link>
      </form>
    </ReportView>
  );
}
