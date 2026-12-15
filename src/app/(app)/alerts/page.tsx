import Link from "next/link";
import { ActionButton, Refresh } from "@/components/actions";
import { ClassTag, Empty, PageHead, Panel } from "@/components/ui";
import { clip, money, stamp } from "@/lib/format";
import { alerts } from "@/server/services/overview";
export const metadata = { title: "Reactivation Alerts" };
const TYPE = { REACTIVATED: "Reactivated", INCOMING: "Received", OUTGOING: "Spent", BALANCE_CHANGE: "Movement", TOKEN_MOVEMENT: "Tokens" };
export default async function Page() {
  const items = await alerts(200);
  return (
    <>
      <Refresh seconds={30} />
      <PageHead title="Reactivation Alerts" text="Every new block is checked against the analysed wallets. A receipt alone does not mean that the owner is back.">{items.some((a) => !a.readAt) && <ActionButton url="/api/alerts">Mark all as read</ActionButton>}</PageHead>
      <Panel flush>{items.length ? <table className="tbl"><thead><tr><th>When</th><th>Event</th><th>Wallet</th><th>What happened</th><th>Last active before</th><th className="num">Value now</th><th>Class now</th></tr></thead>
        <tbody>{items.map((a) => { const prev = (a.data as { previousActivity?: string }).previousActivity; return <tr key={a.id.toString()}><td className="whitespace-nowrap">{!a.readAt && <span className="mr-2 inline-block size-2 rounded-full bg-acid" title="New" />}{stamp(a.createdAt)}</td><td className="font-medium">{TYPE[a.type]}</td><td><Link href={`/wallets/${a.walletId}`} className="font-mono text-[13px] hover:text-acid">{clip(a.wallet.address)}</Link></td><td className="text-soft">{a.message}</td><td className="whitespace-nowrap">{stamp(prev)}</td><td className="num">{money(a.wallet.valueEur?.toFixed())}</td><td><ClassTag value={a.wallet.spendClass} /></td></tr>; })}</tbody></table>
        : <Empty>No analysed wallet has moved since monitoring began.</Empty>}</Panel>
    </>
  );
}
