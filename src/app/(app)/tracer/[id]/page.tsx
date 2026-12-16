import { notFound } from "next/navigation";
import { Tracer } from "@/components/tracer";
import { plain } from "@/server/api";
import { currentUser } from "@/server/auth";
import { viewTrace, type TraceView } from "@/server/tracer/view";

export const metadata = { title: "Wallet Tracer" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [v, user] = await Promise.all([viewTrace(id, 1), currentUser()]);
  if (!v) notFound();
  return <Tracer key={id} initial={plain(v) as TraceView} canDelete={user?.role === "ADMIN" || user?.username === v.createdBy} />;
}
