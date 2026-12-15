import Link from "next/link";
import { Refresh } from "@/components/actions";
import { YearColumns, YearMultiples } from "@/components/charts";
import { Globe } from "@/components/globe";
import { Ring, Spark } from "@/components/spark";
import { ClassTag, Empty, Panel, State } from "@/components/ui";
import { ago, CLASS_NAME, clip, int, money, short } from "@/lib/format";
import { db } from "@/server/db";
import { alerts, dashboard, networks, providers, workers } from "@/server/services/overview";
import { getSettings } from "@/server/settings";

const ORDER = ["ACTIVE", "DORMANT", "LONG_DORMANT", "DEEP_DORMANT", "ANCIENT"];
const DORMANT = ["DORMANT", "LONG_DORMANT", "DEEP_DORMANT", "ANCIENT"] as const;

export default async function Overview() {
  const s = await getSettings();
  const base = { spendClass: { in: [...DORMANT] }, label: null, valueEur: { gte: s.minBalanceEur } };
  const select = { id: true, address: true, valueEur: true, valueUsd: true, spendClass: true, neverSpent: true, firstActivityAt: true, seenFirstAt: true, lastOutgoingAt: true, historyCheckedAt: true, network: { select: { name: true } } } as const;
  const [d, recent, top, al, prov, work, nets] = await Promise.all([
    dashboard(), db.wallet.findMany({ where: base, orderBy: { historyCheckedAt: { sort: "desc", nulls: "last" } }, take: 8, select }),
    db.wallet.findMany({ where: base, orderBy: { valueEur: "desc" }, take: 500, select }), alerts(4), providers(), workers(), networks(),
  ]);
  const cur = s.currency;
  const sum = (basis: string, classes: readonly string[]) => d.classes.filter((c) => c.basis === basis && classes.includes(c.cls)).reduce((n, c) => n + c.wallets, 0);
  const todo = Math.max(d.assessed, d.aboveMin - d.contracts);
  const year = new Date().getUTCFullYear();
  const charted = nets.filter((n) => d.byYear.some((b) => b.network === n.key)).map(({ key, name }) => ({ key, name }));
  // Side by side only for the pair whose colours were checked together. Other pairs can look the same to a colour-blind reader.
  const small = charted.length > 2 || charted.some((n) => !["bitcoin", "ethereum"].includes(n.key));
  const years = Array.from({ length: year - 2008 }, (_, i) => 2009 + i).map((y) => ({ year: y, ...Object.fromEntries(charted.map(({ key: n }) => [n, d.byYear.find((b) => b.year === y && b.network === n)?.wallets ?? 0])) }));
  const since = (w: (typeof top)[number]) => (w.neverSpent ? w.firstActivityAt ?? w.seenFirstAt : w.lastOutgoingAt)!;
  const t = s.thresholds;

  return (
    <>
      <Refresh seconds={30} />
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Network overview</h1>
        <p className="text-sm text-soft">{work.alive ? <State value="OK" text="Workers running" /> : <State value="FAILED" text="Workers stopped" />}<span className="ml-3 text-mute">Updated {ago(d.at)}</span></p>
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel title="Index" aside="Last 24 hours" className="xl:col-span-5">
          <div className="grid items-center gap-4 sm:grid-cols-[1fr_auto]">
            <div className="space-y-2">
              {([["Addresses discovered", short(d.addresses), d.hourly.map((h) => h.addresses), `${int(d.discovered24h)} new in 24 hours`], ["Wallets analysed", short(d.assessed), d.hourly.map((h) => h.assessed), `${int(d.aboveMin)} hold ${money(String(s.minBalanceEur))} or more`]] as const).map(([name, value, trend, note]) => (
                <div key={name} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-[#090c0a] px-4 py-2.5"><div><p className="text-xs text-mute">{name}</p><p className="text-2xl font-semibold">{value}</p><p className="text-xs text-soft">{note}</p></div><Spark values={[...trend]} label={`${name}, by hour`} /></div>
              ))}
              <div className="rounded-lg border border-line bg-[#090c0a] px-4 py-2.5"><p className="text-xs text-mute">Value of analysed wallets</p><p className="text-2xl font-semibold">{money(cur === "EUR" ? d.eur : d.usd, cur, true)}</p><p className="text-xs text-soft">{money(cur === "EUR" ? d.usd : d.eur, cur === "EUR" ? "USD" : "EUR", true)} · {int(d.funded)} wallets with a balance</p></div>
            </div>
            <Ring value={todo ? d.assessed / todo : 0} center={todo ? `${((100 * d.assessed) / todo).toFixed(1)}%` : "–"} caption="of eligible wallets analysed" />
          </div>
        </Panel>
        <Panel title="Latest dormant finds" aside={<Link href="/radar" className="hover:text-acid">Open the radar</Link>} className="xl:col-span-7">
          {recent.length ? <ul className="grid gap-2 md:grid-cols-2">{recent.map((w) => (
            <li key={w.id.toString()}><Link href={`/wallets/${w.id}`} className="flex h-full items-center justify-between gap-3 rounded-lg border border-line bg-[#090c0a] px-3.5 py-3 hover:border-edge">
              <span className="min-w-0"><span className="block truncate font-mono text-[13px]">{clip(w.address)}</span><span className="block text-xs text-mute">{w.network.name} · {w.neverSpent ? "funded" : "spent"} {ago(since(w))}</span></span>
              <span className="text-right"><span className="block font-medium">{money((cur === "EUR" ? w.valueEur : w.valueUsd)?.toFixed(), cur, true)}</span><ClassTag value={w.spendClass} /></span>
            </Link></li>))}</ul> : <Empty>The first wallets are being analysed.</Empty>}
        </Panel>

        <Panel title="Reactivation alerts" aside={<Link href="/alerts" className="hover:text-acid">See all</Link>} className="xl:col-span-4 xl:order-1">
          {al.length ? <ul className="space-y-2">{al.map((a) => <li key={a.id.toString()} className="rounded-lg border border-line bg-[#090c0a] px-3.5 py-2.5"><Link href={`/wallets/${a.walletId}`} className="font-mono text-[13px] hover:text-acid">{clip(a.wallet.address)}</Link><p className="text-xs text-soft">{a.message}</p><p className="text-xs text-mute">{ago(a.createdAt)}</p></li>)}</ul>
            : <p className="text-soft">No movement in a monitored wallet yet. {int(d.reactivated30d)} reactivated in the last 30 days.</p>}
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
            {([[`Over ${t.dormant} year`, DORMANT], [`Over ${t.deep} years`, ["DEEP_DORMANT", "ANCIENT"]], [`Over ${t.ancient} years`, ["ANCIENT"]]] as const).map(([name, cls]) => <div key={name}><dt className="text-xs text-mute">{name} without spending</dt><dd className="text-xl font-semibold">{int(sum("spend", cls))}</dd></div>)}
            <div><dt className="text-xs text-mute">Scans running</dt><dd className="text-xl font-semibold">{d.scansRunning} <span className="text-sm font-normal text-mute">of {d.scansTotal}</span></dd></div>
          </dl>
        </Panel>
        <section className="min-w-0 xl:order-2 xl:col-span-4" aria-label="Dormancy globe">
          <Globe points={top.map((w) => ({ id: w.id.toString(), year: since(w).getUTCFullYear(), eur: Number(w.valueEur), cls: w.spendClass, network: w.network.name }))} />
          <p className="mx-auto -mt-2 max-w-xs text-center text-xs text-mute">Each point is a dormant wallet. Around: year of its last spend. Up: more value. Drag to turn, click to open.</p>
        </section>
        <Panel title="Data sources" aside={`${d.providersUp} of ${d.providersTotal} available`} className="xl:order-3 xl:col-span-4">
          <ul className="max-h-96 space-y-2 overflow-y-auto">{prov.filter((p) => p.state !== "UNUSED").map((p) => <li key={p.key} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-[#090c0a] px-3.5 py-2"><State value={p.state} text={p.name} /><span className="text-xs whitespace-nowrap text-mute">{int(p.requests)} today</span></li>)}</ul>
          <p className="mt-3 text-xs text-mute">A paused source recovers on its own. The rest of the system keeps working.</p>
        </Panel>

        <Panel title="Year of the last spend" aside="Wallets above the minimum balance" className="xl:order-4 xl:col-span-7">
          {small ? <YearMultiples data={years as Record<string, number>[]} series={charted} /> : <YearColumns data={years as Record<string, number>[]} series={charted} />}
          <p className="mt-2 text-xs text-mute">{small && "Each network has its own scale. "}Or of the first receipt, for wallets that never spent. The oldest wallets are analysed first, so recent years are still under-represented.</p>
        </Panel>
        <Panel title="Dormancy classes" flush className="xl:order-5 xl:col-span-5">
          <table className="tbl tbl-tight"><thead><tr><th>Class</th><th className="num">No spending</th><th className="num">Value</th><th className="num">No movement</th><th className="num">Value</th></tr></thead>
            <tbody>{ORDER.map((c) => { const [a, b] = ["spend", "any"].map((x) => d.classes.find((r) => r.basis === x && r.cls === c)); const v = (r: typeof a) => money(r ? (cur === "EUR" ? r.eur : r.usd) : "0", cur, true); return <tr key={c}><td><Link href={`/wallets?class=${c}`} title={CLASS_NAME[c]}><ClassTag value={c} /></Link></td><td className="num">{int(a?.wallets ?? 0)}</td><td className="num">{v(a)}</td><td className="num text-soft">{int(b?.wallets ?? 0)}</td><td className="num text-soft">{v(b)}</td></tr>; })}</tbody></table>
          <p className="border-t border-line px-4 py-3 text-xs text-mute">Strangers often send dust to old addresses. That counts as movement, not as spending, so the first column is the reliable one. Inactive does not mean abandoned.</p>
        </Panel>

        <Panel title="Networks" flush className="xl:order-6 xl:col-span-12">
          <table className="tbl"><thead><tr><th>Network</th><th>State</th><th className="num">Last block</th><th className="num">Blocks read</th><th className="num">Coverage</th><th className="num">Addresses</th><th className="num">Price</th><th>Limits of the data</th></tr></thead>
            <tbody>{nets.map((n) => <tr key={n.key}><td className="font-medium">{n.name}</td><td>{n.implemented ? <State value={n.enabled ? "OK" : "OFF"} text={n.enabled ? "Monitored" : "Off"} /> : <State value="OFF" text="Not available" />}</td><td className="num">{int(n.tipHeight)}</td><td className="num">{n.implemented ? int(n.blocks) : "–"}</td><td className="num">{n.tipHeight ? `${((100 * n.blocks) / n.tipHeight).toFixed(3)}%` : "–"}</td><td className="num">{n.implemented ? int(n.addresses) : "–"}</td><td className="num">{money(cur === "EUR" ? n.eur : n.usd, cur)}</td><td className="min-w-72 text-xs text-mute">{n.coverageNote}</td></tr>)}</tbody></table>
        </Panel>
      </div>
    </>
  );
}
