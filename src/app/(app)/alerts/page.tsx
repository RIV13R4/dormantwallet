import Link from "next/link";
import { ActionButton, Refresh } from "@/components/actions";
import { ALERT_NAME, ClassTag, Empty, PageHead, Panel } from "@/components/ui";
import { clip, int, money, stamp } from "@/lib/format";
import { alertPage, alertQuery, networks } from "@/server/services/overview";
import { ALERT_TYPES, getSettings } from "@/server/settings";
export const metadata = { title: "Reactivation Alerts" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = alertQuery.parse({ ...Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])), size: 50 });
  const [{ items, total }, nets, s] = await Promise.all([alertPage(f), networks(), getSettings()]);
  const pages = Math.max(1, Math.ceil(total / f.size));
  const filtered = !!(f.type || f.network || f.unread);
  const link = (page: number) => `/alerts?${new URLSearchParams({ ...(f.type && { type: f.type }), ...(f.network && { network: f.network }), ...(f.unread && { unread: "1" }), page: String(page) })}`;
  const off = ALERT_TYPES.filter((t) => !s.alertTypes.includes(t));
  return (
    <>
      <Refresh seconds={30} />
      <PageHead title="Reactivation Alerts" text="Analysed wallets are watched in every new block. On networks whose blocks are not followed, the balance of the dormant ones is read again in turns instead. A receipt alone does not mean that the owner is back."><ActionButton url="/api/alerts">Mark every alert as read</ActionButton></PageHead>
      <form key={link(0)} action="/alerts" className="panel mb-4 flex flex-wrap items-end gap-3 p-4">
        <label className="w-44"><span className="lbl">Event</span><select name="type" defaultValue={f.type ?? ""} className="field"><option value="">All</option>{ALERT_TYPES.map((t) => <option key={t} value={t}>{ALERT_NAME[t]}</option>)}</select></label>
        <label className="w-44"><span className="lbl">Network</span><select name="network" defaultValue={f.network ?? ""} className="field"><option value="">All</option>{nets.filter((n) => n.implemented).map((n) => <option key={n.key} value={n.key}>{n.name}</option>)}</select></label>
        <label className="flex items-center gap-2 pb-1.5"><input type="checkbox" name="unread" value="1" defaultChecked={f.unread} className="size-4 accent-[#b5f22b]" />Only new ones</label>
        <button className="btn btn-main">Apply filters</button>{filtered && <Link href="/alerts" className="btn">Reset</Link>}
        <p className="ml-auto text-right text-sm text-soft"><b className="text-ink">{int(total)}</b> alerts{off.length > 0 && <span className="block text-xs text-mute">Turned off in Settings: {off.map((t) => ALERT_NAME[t]).join(", ")}</span>}</p>
      </form>
      <Panel flush className="overflow-x-auto">{items.length ? <table className="tbl"><thead><tr><th>When</th><th>Event</th><th>Wallet</th><th>What happened</th><th>Last active before</th><th className="num">Value now</th><th>Class now</th><th><span className="sr-only">Mark</span></th></tr></thead>
        <tbody>{items.map((a) => { const prev = (a.data as { previousActivity?: string }).previousActivity; return <tr key={a.id.toString()}><td className="whitespace-nowrap">{!a.readAt && <span className="mr-2 inline-block size-2 rounded-full bg-acid" role="img" aria-label="New" title="New" />}{stamp(a.createdAt)}</td><td className="font-medium whitespace-nowrap">{ALERT_NAME[a.type]}</td><td><Link href={`/wallets/${a.walletId}`} className="font-mono text-[13px] hover:text-acid" title={a.wallet.address}>{clip(a.wallet.address)}</Link><span className="block text-xs text-mute">{a.wallet.network.name}</span></td><td className="text-soft">{a.message}</td><td className="whitespace-nowrap">{stamp(prev)}</td><td className="num">{money(a.wallet.valueEur?.toFixed())}</td><td><ClassTag value={a.wallet.spendClass} /></td><td><ActionButton method="PATCH" url={`/api/alerts/${a.id}`} body={{ read: !a.readAt }} className="text-xs whitespace-nowrap text-mute hover:text-acid">{a.readAt ? "Mark as new" : "Mark as read"}</ActionButton></td></tr>; })}</tbody></table>
        : <Empty>{filtered ? "No alert matches these filters." : "No analysed wallet has moved since monitoring began."}</Empty>}</Panel>
      {pages > 1 && <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-3">{f.page > 1 && <Link className="btn" href={link(f.page - 1)}>Previous</Link>}<span className="text-sm text-soft">Page {f.page} of {int(pages)}</span>{f.page < pages && <Link className="btn" href={link(f.page + 1)}>Next</Link>}</nav>}
    </>
  );
}
