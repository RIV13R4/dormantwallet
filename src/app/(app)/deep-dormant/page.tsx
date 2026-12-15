import { PageHead } from "@/components/ui";
import { WalletBrowser, type Search } from "@/components/wallet-browser";
import { getSettings } from "@/server/settings";
export const metadata = { title: "Deep Dormant" };
export default async function Page({ searchParams }: { searchParams: Search }) {
  const { thresholds: t } = await getSettings();
  return <><PageHead title="Deep Dormant" text={`Between ${t.deep} and ${t.ancient} years without spending. “Measure by” changes it to any movement.`} /><WalletBrowser path="/deep-dormant" search={searchParams} fixed={{ class: "DEEP_DORMANT" }} /></>;
}
