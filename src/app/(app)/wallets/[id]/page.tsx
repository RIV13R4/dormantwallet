import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton, Copy, Refresh } from "@/components/actions";
import { ValueArea, YearColumns } from "@/components/charts";
import { LinkForm } from "@/components/intel-forms";
import { Out, published } from "@/components/intel-ui";
import { ClassTag, Empty, Fact, Meter, Panel } from "@/components/ui";
import { ago, clip, day, EXPLORER, int, money, stamp } from "@/lib/format";
import { networkInfo } from "@/networks";
import { currentUser } from "@/server/auth";
import { assess } from "@/server/domain/dormancy";
import { formatUnits } from "@/server/domain/units";
import { evidenceStatus, linkable } from "@/server/intelligence/records";
import { big } from "@/server/services/store";
import { getWallet, walletActivity, walletBalances, walletIntelligence, walletTransactions } from "@/server/services/wallets";
import { getSettings } from "@/server/settings";
import { TRACEABLE } from "@/server/tracer/types";

export const metadata = { title: "Wallet" };
const TABS = [["overview", "Overview"], ["transactions", "Transactions"], ["balance", "Balance History"], ["activity", "Activity"], ["intelligence", "Historical Intelligence"], ["security", "Security Findings"]] as const;
const PART: Record<string, string> = { inactivity: "Time without movement", spending: "Time without spending", density: "Low activity over its life", recent: "Quiet recently" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; page?: string }> }) {
  const { id } = await params;
  const { tab: t, page } = await searchParams;
  const w = await getWallet(id);
  if (!w) notFound();
  const tab = TABS.find(([k]) => k === t)?.[0] ?? "overview";
  const s = await getSettings();
  const n = w.network;
  const pending = !w.historyCheckedAt && !w.historyError && w.kind !== "CONTRACT";
  const native = w.balance ? `${formatUnits(big(w.balance), n.decimals)} ${n.symbol}` : "–";
  // An address whose history was never read has no note either.
  const confidenceNote = w.confidenceNote ?? (w.historyCheckedAt ? "The listed history adds up exactly to the balance." : "Its history has not been read.");
  const checked = networkInfo(n.key)?.tokens.length ?? 0;
  return (
    <>
      {pending && <Refresh seconds={4} />}
      <p className="mb-2 text-sm text-mute"><Link href="/wallets" className="hover:text-acid">Wallet Database</Link> / {n.name}</p>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="font-mono text-lg font-medium break-all sm:text-xl">{w.address}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-3 text-sm"><Copy text={w.address} /><a className="text-xs text-mute hover:text-acid" href={EXPLORER[n.key]?.address + w.address} target="_blank" rel="noreferrer noopener">Public explorer ↗</a>{w.label && <span className="text-warn">{w.label}</span>}{w.kind === "CONTRACT" && <span className="text-warn">Smart contract</span>}</p></div>
        <span className="flex flex-wrap items-center gap-2">{TRACEABLE.includes(n.key) && <Link href={`/tracer?network=${n.key}&address=${w.address}`} className="btn">Trace</Link>}<Link href={`/intelligence/report/${w.id}`} className="btn">Report</Link><ActionButton url={`/api/wallets/${w.id}`} done="Queued. It takes a few seconds.">Verify now</ActionButton></span>
      </div>
      {pending && <p className="panel mb-4 px-4 py-3 text-soft">{w.balanceCheckedAt ? "Its history has not been read yet." : "Its balance has not been read yet."} {Number(w.valueEur ?? 0) < s.minBalanceEur && w.balanceCheckedAt ? "It is below the minimum balance, so it is only analysed on request." : "It is in the queue."}</p>}
      {w.historyError && <p className="panel mb-4 border-[#63302b] px-4 py-3">The history could not be read ({w.historyAttempts} attempts): {w.historyError}</p>}
      <nav aria-label="Wallet sections" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">{TABS.map(([k, name]) => <Link key={k} href={`/wallets/${w.id}${k === "overview" ? "" : `?tab=${k}`}`} scroll={false} aria-current={k === tab ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 whitespace-nowrap ${k === tab ? "border-acid font-medium text-ink" : "border-transparent text-soft hover:text-ink"}`}>{name}</Link>)}</nav>
      {tab === "overview" && <OverviewTab />}
      {tab === "transactions" && <Transactions />}
      {tab === "balance" && <Balances />}
      {tab === "activity" && <ActivityTab />}
      {tab === "intelligence" && <Intelligence />}
      {tab === "security" && <Security />}
    </>
  );

  async function OverviewTab() {
    const r = assess(w!, new Date(), s.thresholds);
    const tokens = new Map((await walletBalances(id)).filter((b) => b.token).map((b) => [b.tokenId, b]));
    const held = [...tokens.values()].filter((b) => b.valueEur ? b.valueEur.gte("0.01") : !b.amount.isZero());
    return (
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Balance" className="lg:col-span-2">
          <p className="text-3xl font-semibold">{money((s.currency === "EUR" ? w!.valueEur : w!.valueUsd)?.toFixed(), s.currency)}</p>
          <p className="mt-0.5 break-all text-soft">{native} <span className="text-mute">· {money((s.currency === "EUR" ? w!.valueUsd : w!.valueEur)?.toFixed(), s.currency === "EUR" ? "USD" : "EUR")}</span></p>
          {checked > 0 && <div className="mt-4 border-t border-line pt-3"><p className="text-sm font-medium">Tokens <span className="font-normal text-mute">not included above</span></p>{held.length ? <ul className="mt-1 space-y-1">{held.map((b) => <li key={b.tokenId} className="flex justify-between gap-3"><span>{formatUnits(big(b.amount), b.token!.decimals, 6)} {b.token!.symbol}</span><span className="text-soft">{money(b.valueEur?.toFixed())}</span></li>)}</ul> : <p className="text-sm text-mute">None of the {checked} tokens on the checked list worth a cent or more.</p>}</div>}
          <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-3">
            <Fact label="First activity">{w!.firstActivityAt ? day(w!.firstActivityAt) : <>Unknown. Seen by {day(w!.seenFirstAt)}</>}</Fact>
            <Fact label="Last movement">{stamp(w!.lastActivityAt)}</Fact>
            <Fact label="Last receipt">{w!.lastIncomingAt ? stamp(w!.lastIncomingAt) : w!.historyCheckedAt ? "Not dated" : "–"}</Fact>
            <Fact label="Last spend">{w!.neverSpent ? "Never spent" : w!.lastOutgoingAt ? stamp(w!.lastOutgoingAt) : w!.historyCheckedAt ? "Not dated" : "–"}</Fact>
            <Fact label={n.model === "ACCOUNT" ? "Transactions sent" : "Transactions"}>{int(w!.txCount)}</Fact>
            <Fact label="Received in total">{w!.totalReceived ? `${formatUnits(big(w!.totalReceived), n.decimals, 4)} ${n.symbol}` : "Not available"}</Fact>
            <Fact label="Discovered">{stamp(w!.discoveredAt)}</Fact><Fact label="Balance verified">{ago(w!.balanceCheckedAt)}</Fact><Fact label="History verified">{ago(w!.historyCheckedAt)}</Fact>
          </dl>
        </Panel>
        <Panel title="Dormancy">
          <p className="flex items-baseline gap-2"><span className="text-3xl font-semibold">{w!.score ?? "–"}</span><span className="text-mute">of 100</span></p>
          <dl className="my-3 space-y-2"><div className="flex items-center justify-between"><dt className="text-soft">By spending</dt><dd><ClassTag value={w!.spendClass} /></dd></div><div className="flex items-center justify-between"><dt className="text-soft">By any movement</dt><dd><ClassTag value={w!.classification} /></dd></div></dl>
          {w!.classification !== "UNASSESSED" && <ul className="space-y-2.5 border-t border-line pt-3">{r.components.map((c) => <li key={c.key}><p className="mb-1 flex justify-between text-xs"><span className="text-soft">{PART[c.key]}</span><span>{c.value === null ? "Unknown, left out" : `${(c.value * c.weight).toFixed(1)} of ${c.weight}`}</span></p><Meter value={(c.value ?? 0) * 100} label={PART[c.key]} /></li>)}</ul>}
          <p className="mt-4 border-t border-line pt-3 text-sm"><b className="font-medium">Confidence: {w!.confidence.toLowerCase()}.</b> <span className="text-soft">{confidenceNote}</span></p>
          <p className="mt-2 text-xs text-mute">Inactive does not mean abandoned.</p>
        </Panel>
      </div>
    );
  }

  async function Transactions() {
    const p = Math.max(1, Number(page) || 1);
    const r = await walletTransactions(id, p);
    return (
      <Panel flush>
        {r.items.length ? <table className="tbl"><thead><tr><th>Date</th><th>Direction</th><th className="num">Change in balance</th><th className="num">Block</th><th>Transaction</th></tr></thead><tbody>{r.items.map((a) => (
          <tr key={a.transactionId.toString()}><td className="whitespace-nowrap">{stamp(a.time)}</td><td>{a.direction === "OUT" ? "Spent" : "Received"}</td><td className="num">{formatUnits(big(a.amount), n.decimals)} {n.symbol}</td><td className="num">{int(a.transaction.height)}</td>
            <td>{a.transaction.hash.startsWith("block:") ? <span className="text-xs text-mute">Internal transfer, block reward or withdrawal</span> : <a className="font-mono text-[13px] hover:text-acid" href={EXPLORER[n.key].tx + a.transaction.hash} target="_blank" rel="noreferrer noopener">{clip(a.transaction.hash, 14, 8)} ↗</a>}</td></tr>))}</tbody></table> : <Empty>{n.model === "ACCOUNT" ? "Dates come from account state. Use “Verify now” to locate the exact transactions." : "No transaction has been stored for this wallet."}</Empty>}
        <p className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-mute"><span>{int(r.total)} stored. {n.model === "ACCOUNT" ? n.key === "ethereum" ? "Only the first use, the last change and the last spend are kept for Ethereum accounts." : `Only the key events are kept for ${n.name} accounts.` : w!.historyComplete ? "This is the whole history." : "Only the most recent part of the history is kept."}</span>
          <span className="flex gap-3">{p > 1 && <Link className="hover:text-acid" href={`?tab=transactions&page=${p - 1}`}>Previous</Link>}{p * r.size < r.total && <Link className="hover:text-acid" href={`?tab=transactions&page=${p + 1}`}>Next</Link>}</span></p>
      </Panel>
    );
  }

  async function Balances() {
    const rows = await walletBalances(id);
    const own = rows.filter((r) => !r.token);
    return (
      <div className="space-y-4">
        {own.length > 0 && <Panel title="Native balance as observed"><ValueArea data={[...own, { ...own[own.length - 1], observedAt: w!.balanceCheckedAt ?? new Date() }].map((r) => ({ at: r.observedAt.getTime(), value: Number(r.valueEur ?? 0), text: `${formatUnits(big(r.amount), n.decimals, 6)} ${n.symbol}` }))} /><p className="text-xs text-mute">Starts on the day DORMANTWALLET first read this balance. Values use the price of each day.</p></Panel>}
        <Panel flush>{rows.length ? <table className="tbl"><thead><tr><th>Observed</th><th>Asset</th><th className="num">Amount</th><th className="num">Value then</th></tr></thead><tbody>{[...rows].reverse().map((r) => <tr key={r.id.toString()}><td className="whitespace-nowrap">{stamp(r.observedAt)}</td><td>{r.token?.symbol ?? n.symbol}</td><td className="num">{formatUnits(big(r.amount), r.token?.decimals ?? n.decimals)}</td><td className="num">{money(r.valueEur?.toFixed())}</td></tr>)}</tbody></table> : <Empty>No balance above zero has been observed.</Empty>}</Panel>
      </div>
    );
  }

  async function ActivityTab() {
    const rows = await walletActivity(id);
    if (!rows.length) return <Panel><Empty>{n.model === "ACCOUNT" ? "Use “Verify now” to locate the key transactions of this account." : "No activity has been stored for this wallet."}</Empty></Panel>;
    const first = rows[0].year, last = new Date().getUTCFullYear();
    const data = Array.from({ length: last - first + 1 }, (_, i) => ({ year: first + i, incoming: rows.find((r) => r.year === first + i)?.incoming ?? 0, outgoing: rows.find((r) => r.year === first + i)?.outgoing ?? 0 }));
    return <Panel title="Stored transactions by year"><YearColumns data={data} series={[{ key: "incoming", name: "Received" }, { key: "outgoing", name: "Spent" }]} />
      <p className="text-xs text-mute">{n.model === "ACCOUNT" ? n.key === "ethereum" ? "Ethereum accounts only show their key events: first use, last change and last spend." : `${n.name} accounts only show their key events, such as the last spend.` : w!.historyComplete ? "Whole history." : "Most recent part of the history."}</p></Panel>;
  }

  async function Intelligence() {
    const { scores } = await walletIntelligence(id);
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="How we know"><ul className="space-y-2 text-soft">
          <li>First seen by our scanners in a block of {stamp(w!.seenFirstAt)}, and last in one of {stamp(w!.seenLastAt)}.</li>
          {w!.discoveryTx && /^[^\s:]{40,}$/.test(w!.discoveryTx) ? <li>Discovery transaction: <a className="font-mono text-[13px] break-all hover:text-acid" href={EXPLORER[n.key].tx + w!.discoveryTx} target="_blank" rel="noreferrer noopener">{w!.discoveryTx} ↗</a></li> : w!.discoveryTx ? <li>Discovered through a {w!.discoveryTx}.</li> : <li>Added by hand.</li>}
          <li>{confidenceNote}</li><li>{n.coverageNote}</li></ul></Panel>
        <Panel title="Score over time" flush>{scores.length ? <table className="tbl"><thead><tr><th>Date</th><th className="num">Score</th><th>Class by movement</th></tr></thead><tbody>{scores.map((x) => <tr key={x.id.toString()}><td>{stamp(x.at)}</td><td className="num">{x.score}</td><td><ClassTag value={x.classification} /></td></tr>)}</tbody></table> : <Empty>Not scored yet.</Empty>}</Panel>
      </div>
    );
  }

  async function Security() {
    const [{ risks }, user] = await Promise.all([walletIntelligence(id), currentUser()]);
    const admin = user?.role === "ADMIN";
    return (
      <div className="space-y-4">
        <Panel title={`Historical risk status: ${evidenceStatus(risks.length)}`}>{risks.length ? <ul className="divide-y divide-line">{risks.map((x) => <li key={x.id.toString()} className="py-3 first:pt-0">
          <p className="flex flex-wrap items-start justify-between gap-2"><Link className="font-medium hover:text-acid" href={x.vulnerability ? `/vulnerabilities/${x.vulnerability.id}` : `/exposure/${x.incident!.id}`}>{x.vulnerability ? `${published(x.vulnerability.identifier)}: ${x.vulnerability.title}` : x.incident!.name}</Link>{admin && <ActionButton method="DELETE" url={`/api/assessments/${x.id}`}>Remove link</ActionButton>}</p>
          <p className="mt-1 whitespace-pre-wrap text-soft">{x.note}</p><p className="mt-1 text-xs text-mute"><Out href={x.evidenceUrl}>Evidence about this wallet</Out> · linked by {x.createdBy} on {stamp(x.createdAt)}</p></li>)}</ul>
          : <p className="max-w-3xl text-soft">Nobody has linked a finding or an incident to this wallet. That does not mean that it is safe or unsafe, only that there is no evidence here. Its age, the years in which it was used, its balance and its class are not evidence, so they never create or suggest a finding. This system does not test keys.</p>}
          {risks.length > 0 && <p className="mt-2 border-t border-line pt-3 text-xs text-mute">This is a count of records, not a risk score.</p>}</Panel>
        {admin && <Panel title="Link a record with evidence"><LinkForm walletId={w!.id.toString()} records={await linkable()} /></Panel>}
      </div>
    );
  }
}
