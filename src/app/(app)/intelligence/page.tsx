import Link from "next/link";
import { PageHead, Panel } from "@/components/ui";
import { int, money } from "@/lib/format";
import { db } from "@/server/db";
import { evidenceStatus } from "@/server/intelligence/records";
import { plain } from "@/server/api";
import { getSettings } from "@/server/settings";
export const metadata = { title: "Wallet Intelligence" };
export default async function Page() {
  const s = await getSettings();
  const [scores, confidence, special, findings, incidents, linked] = await Promise.all([
    db.$queryRaw<{ band: number; wallets: number; eur: string }[]>`SELECT least("score" / 20, 4)::int AS band, count(*)::int AS wallets, sum("valueEur")::text AS eur FROM "Wallet" WHERE "score" IS NOT NULL AND "label" IS NULL AND "valueEur" >= ${s.minBalanceEur} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ confidence: string; wallets: number }[]>`SELECT "confidence"::text, count(*)::int AS wallets FROM "Wallet" WHERE "classification" <> 'UNASSESSED' GROUP BY 1 ORDER BY 1 DESC`,
    db.$queryRaw`SELECT count(*) FILTER (WHERE "neverSpent" AND "spendClass" <> 'ACTIVE')::int AS never, coalesce(sum("valueEur") FILTER (WHERE "neverSpent" AND "spendClass" <> 'ACTIVE'), 0)::text AS "neverEur",
      count(*) FILTER (WHERE "classification" = 'ACTIVE' AND "spendClass" <> 'ACTIVE')::int AS dusted, coalesce(sum("valueEur") FILTER (WHERE "classification" = 'ACTIVE' AND "spendClass" <> 'ACTIVE'), 0)::text AS "dustedEur" FROM "Wallet" WHERE "classification" <> 'UNASSESSED' AND "label" IS NULL AND "valueEur" >= ${s.minBalanceEur}`,
    db.vulnerability.count({ where: { status: { not: "NOT_RELEVANT" } } }), db.securityIncident.count({ where: { status: { not: "NOT_RELEVANT" } } }),
    db.wallet.findMany({ where: { risks: { some: {} } }, take: 20, orderBy: { id: "desc" }, select: { id: true, address: true, network: { select: { name: true } }, _count: { select: { risks: true } } } }),
  ]);
  const [x] = plain(special) as { never: number; neverEur: string; dusted: number; dustedEur: string }[];
  const CONF: Record<string, string> = { HIGH: "The whole life of the address was taken into account and matches its balance.", MEDIUM: "The key dates are known, but the history is partial or does not match exactly.", LOW: "The last spend could not be dated.", NONE: "No activity could be confirmed." };
  return (
    <>
      <PageHead title="Wallet Intelligence" text="What the history of the analysed wallets shows, and how far it can be trusted."><Link href="/intelligence/report" className="btn">Security report</Link></PageHead>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Dormant, yet receiving funds"><p className="text-3xl font-semibold">{int(x.dusted)}</p><p className="text-soft">{money(x.dustedEur, "EUR", true)}. Nothing spent for over {s.thresholds.dormant} year, but someone sent funds within it. Looking only at the last transaction would call them active.</p><Link href={`/wallets?basis=any&class=ACTIVE&minEur=${s.minBalanceEur}&sort=score`} className="btn mt-3">See the active ones by score</Link></Panel>
        <Panel title="Dormant and never spent"><p className="text-3xl font-semibold">{int(x.never)}</p><p className="text-soft">{money(x.neverEur, "EUR", true)} that has not moved since it first arrived.</p><Link href={`/wallets?neverSpent=1&minYears=${s.thresholds.dormant}&minEur=${s.minBalanceEur}`} className="btn mt-3">Open the list</Link></Panel>
        <Panel title="Dormancy Score" flush><table className="tbl"><thead><tr><th>Score</th><th className="num">Wallets</th><th className="num">Value</th></tr></thead><tbody>{[4, 3, 2, 1, 0].map((b) => { const r = scores.find((r) => r.band === b); return <tr key={b}><td>{b * 20} to {b === 4 ? 100 : b * 20 + 19}</td><td className="num">{int(r?.wallets ?? 0)}</td><td className="num">{money(r?.eur ?? "0", "EUR", true)}</td></tr>; })}</tbody></table></Panel>
        <Panel title="Confidence in the history" flush><table className="tbl"><tbody>{confidence.map((c) => <tr key={c.confidence}><td className="font-medium">{c.confidence[0] + c.confidence.slice(1).toLowerCase()}</td><td className="text-xs text-soft">{CONF[c.confidence]}</td><td className="num">{int(c.wallets)}</td></tr>)}</tbody></table></Panel>
        <Panel title="Security library"><p className="text-soft">Published weaknesses of wallet software and documented incidents. They are about programs and companies, not about the wallets of this index.</p><p className="mt-3 flex flex-wrap gap-2"><Link href="/vulnerabilities" className="btn">{int(findings)} findings</Link><Link href="/exposure" className="btn">{int(incidents)} incidents</Link></p></Panel>
        <Panel title="Wallets with linked evidence">{linked.length ? <ul className="space-y-1.5">{linked.map((w) => <li key={w.id.toString()}><Link href={`/wallets/${w.id}?tab=security`} className="font-mono text-[13px] break-all hover:text-acid">{w.address}</Link><span className="block text-xs text-mute">{w.network.name}, {evidenceStatus(w._count.risks)}</span></li>)}</ul> : <p className="text-soft">No evidence recorded. A record is linked only by an administrator who cites a public source about that particular wallet. Age, balance and class are not evidence.</p>}</Panel>
        <Panel title="How the score works" className="lg:col-span-2">
          <table className="tbl"><thead><tr><th>Component</th><th className="num">Weight</th><th>Full marks when</th></tr></thead><tbody>
            <tr><td>Time without spending</td><td className="num">50</td><td>10 years since the last spend, or since the first receipt if it never spent</td></tr>
            <tr><td>Time without movement</td><td className="num">30</td><td>10 years since the last transaction of any kind</td></tr>
            <tr><td>Low activity over its life</td><td className="num">10</td><td>Close to zero transactions a year</td></tr>
            <tr><td>Quiet recently</td><td className="num">10</td><td>No receipt in the last 2 years</td></tr></tbody></table>
          <p className="mt-3 max-w-3xl text-soft">When something is not known it is left out and the rest is scaled to 100, never guessed. The score measures stillness. It does not say that a wallet is abandoned, who owns it or whether it is safe.</p>
        </Panel>
      </div>
    </>
  );
}
