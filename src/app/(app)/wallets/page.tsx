import { PageHead } from "@/components/ui";
import { WalletBrowser, type Search } from "@/components/wallet-browser";
export const metadata = { title: "Wallet Database" };
export default function Page({ searchParams }: { searchParams: Search }) {
  return <><PageHead title="Wallet Database" text="Every address found, with its verified balance and history. Wallets below the minimum balance keep their balance but are not analysed." /><WalletBrowser path="/wallets" search={searchParams} /></>;
}
