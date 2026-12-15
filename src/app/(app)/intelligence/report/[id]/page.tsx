import Link from "next/link";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/intel-ui";
import { walletReport } from "@/server/intelligence/reports";

export const metadata = { title: "Wallet report" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = /^\d{1,18}$/.test(id) ? await walletReport(BigInt(id)) : null;
  if (!r) notFound();
  return <><p className="no-print mb-2 text-sm text-mute"><Link href={`/wallets/${id}`} className="hover:text-acid">Back to the wallet</Link></p><ReportView report={r} files={`/api/reports/wallet/${id}`} /></>;
}
