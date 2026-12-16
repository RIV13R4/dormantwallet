import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EcdsaResults } from "@/components/ecdsa";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "ECDSA Signature Analysis — DormantWallet" };
export const dynamic = "force-dynamic";

export default async function EcdsaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const analysis = await db.ecdsaAnalysis.findUnique({
    where: { id: parseInt(id) },
    include: { network: { select: { key: true, name: true } } },
  });
  if (!analysis) notFound();

  // Mark as viewed server-side too (the GET API also does it, but cover the direct page load)
  if (analysis.status === "DONE" && !analysis.viewedAt) {
    await db.ecdsaAnalysis.update({ where: { id: analysis.id }, data: { viewedAt: new Date() } });
  }

  return (
    <div>
      {/* @ts-expect-error result is Json but we pass it typed */}
      <EcdsaResults initial={analysis} />
    </div>
  );
}
