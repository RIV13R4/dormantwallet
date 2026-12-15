import { PageHead } from "@/components/ui";
import { WalletBrowser, type Search } from "@/components/wallet-browser";
import { getSettings } from "@/server/settings";
export const metadata = { title: "Ancient Wallets" };
export default async function Page({ searchParams }: { searchParams: Search }) {
  const { thresholds: t } = await getSettings();
  return <><PageHead title="Ancient Wallets" text={`More than ${t.ancient} years without spending. “Measure by” changes it to any movement. The keys may be lost, or their owner may simply be waiting: the chain cannot tell.`} /><WalletBrowser path="/ancient" search={searchParams} fixed={{ class: "ANCIENT" }} /></>;
}
