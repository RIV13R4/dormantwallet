import { Refresh } from "@/components/actions";
import { money } from "@/lib/format";
import { PageHead, Panel, Picks } from "@/components/ui";
import { WalletTable } from "@/components/wallet-table";
import { networks } from "@/server/services/overview";
import { listWallets, walletQuery } from "@/server/services/wallets";
import { getSettings } from "@/server/settings";
export const metadata = { title: "Wallet Radar" };
export default async function Page({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const [s, nets, { network }] = await Promise.all([getSettings(), networks(), searchParams]);
  const shown = nets.filter((n) => n.implemented && (n.enabled || n.blocks > 0));
  const pick = shown.find((n) => n.key === network)?.key;
  const q = (o: object) => listWallets(walletQuery.parse({ size: 15, minEur: s.minBalanceEur, network: pick, ...o }));
  const [fresh, top] = await Promise.all([q({ sort: "discovered", minYears: s.thresholds.dormant }), q({ sort: "score", minYears: s.thresholds.dormant })]);
  return (
    <>
      <Refresh seconds={20} />
      <PageHead title="Wallet Radar" text={`Dormant wallets with ${money(String(s.minBalanceEur))} or more, as the scanners find them. Refreshes by itself.`} />
      <div className="mb-4"><Picks label="Network" value={pick} options={[{ name: "All networks" }, ...shown]} href={(k) => (k ? `/radar?network=${k}` : "/radar")} /></div>
      <div className="space-y-4">
        <Panel title="Most recently discovered" flush><WalletTable items={fresh.items} currency={s.currency} /></Panel>
        <Panel title="Highest dormancy score" flush><WalletTable items={top.items} currency={s.currency} /></Panel>
      </div>
    </>
  );
}
