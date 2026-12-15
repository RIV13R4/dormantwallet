import { RecordForm } from "@/components/intel-forms";
import { PageHead, Panel } from "@/components/ui";
import { currentUser } from "@/server/auth";
export const metadata = { title: "Add finding" };
export default async function Page() {
  if ((await currentUser())?.role !== "ADMIN") return <PageHead title="Add finding" text="Only an administrator can add records." />;
  return <><PageHead title="Add finding" text="For a weakness that a public document describes and the automatic sources do not bring." /><Panel><RecordForm kind="vulnerability" /></Panel></>;
}
