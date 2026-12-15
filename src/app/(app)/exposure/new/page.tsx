import { RecordForm } from "@/components/intel-forms";
import { PageHead, Panel } from "@/components/ui";
import { currentUser } from "@/server/auth";
export const metadata = { title: "Add incident" };
export default async function Page() {
  if ((await currentUser())?.role !== "ADMIN") return <PageHead title="Add incident" text="Only an administrator can add records." />;
  return <><PageHead title="Add incident" text="For an incident that a public document describes. Only the description of what happened, never the data involved." /><Panel><RecordForm kind="incident" /></Panel></>;
}
