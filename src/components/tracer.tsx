"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ago, clip, day, EXPLORER, int, money, stamp } from "@/lib/format";
import type { AddressView, TraceView } from "@/server/tracer/view";
import { Copy, send, useAction } from "./actions";
import { NEW_COINS, TracerGraph } from "./tracer-graph";
import { Empty, Fact, Meter, Panel } from "./ui";

type Known = { name: string; kind: string; source: string } | null;
const REASON: Record<string, [string, string]> = {
  MINED: ["Newly mined coins", "The trail ends here: these coins had no earlier owner."],
  KNOWN: ["Named service", "It came out of a service that holds coins of many people. Only that service knows whose they were."],
  CONTRACT: ["Smart contract", "Exchanges, bridges and wallets with rules are contracts. The trail is not continued unless you open it."],
  SANCTIONED: ["On the OFAC sanctions list", "The trail is not continued past it."],
  BUSY: ["Very busy address", "Probably a service. Coins of many people mix in it, so the trail is not continued."],
  MIXED: ["CoinJoin shape", "Who paid whom cannot be known from that transaction."],
  NOT_OPENED: ["Not opened yet", "Open it to continue the trail."],
  NOT_READ: ["Not read", "The source did not give its transfers, or they are still being read."],
  NO_RECEIPTS: ["No earlier receipts", "Nothing that the source lists explains where its funds came from."],
  CIRCULAR: ["Returns to an earlier address", "The money goes round in a circle here."],
};
const AMOUNTS = [0, 1, 10, 100, 1000, 10_000, 100_000];
const at = (ms: number) => new Date(ms);
const worth = (e: { eur: number; priced: boolean }) => (e.priced || e.eur ? money(String(e.eur)) : "No price");
const plural = (n: number, one: string, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;

function Address({ id, known, onSelect }: { id: string; known: Known; onSelect: (id: string) => void }) {
  if (id === NEW_COINS) return <>Newly mined coins</>;
  return (
    <button type="button" className="text-left hover:text-acid" title={id} onClick={() => onSelect(id)}>
      {known && <span className={`block ${known.kind === "SANCTIONED" ? "text-bad" : ""}`} title={known.source}>{known.kind === "SANCTIONED" ? "! " : ""}{known.name}</span>}
      <span className={`font-mono text-[13px] ${known ? "text-mute" : ""}`}>{clip(id)}</span>
    </button>
  );
}
const TxLink = ({ base, tx }: { base: string; tx: string }) => <a className="font-mono text-[13px] hover:text-acid" href={base + tx} target="_blank" rel="noreferrer noopener">{clip(tx, 10, 6)} ↗</a>;
const Key = ({ color, children }: { color: string; children: ReactNode }) => <span className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-5 rounded" style={{ background: color }} />{children}</span>;

export function Tracer({ initial, canDelete }: { initial: TraceView; canDelete: boolean }) {
  const [view, setView] = useState(initial);
  const [min, setMin] = useState(1);
  const [selected, setSelected] = useState(initial.address);
  const [about, setAbout] = useState<AddressView | null>(null);
  const [lost, setLost] = useState("");
  const { busy, error, run, router } = useAction();
  const url = `/api/traces/${view.id}`;
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const v = await send<TraceView>("GET", `${url}?min=${min}`);
      if (mine === turn.current) { setView(v); setLost(""); }
    } catch (e) { if (mine === turn.current) setLost((e as Error).message); }
  }, [url, min]);
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else void load(); }, [load]);

  const working = !!view.running || view.nodes.some((n) => n.state === "READING");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => { if (!document.hidden) void load(); }, 3000);
    return () => clearInterval(t);
  }, [working, load]);

  const node = view.nodes.find((n) => n.id === selected);
  useEffect(() => {
    let live = true;
    setAbout((a) => (a?.address === selected ? a : null));
    send<AddressView>("GET", `${url}/address?address=${encodeURIComponent(selected)}`).then((a) => { if (live) setAbout(a); }).catch((e) => { if (live) setLost((e as Error).message); });
    return () => { live = false; };
  }, [url, selected, node?.state, view.opened]);

  const open = (address: string) => void run(async () => { await send("POST", url, { action: "open", address }); setSelected(address); await load(); });
  const explorer = EXPLORER[view.network.key];
  // Dust from strangers would fill the list with lines that say nothing.
  const main = view.origins.filter((o, i) => i < 10 && (i < 3 || o.share >= 0.001)), rest = view.origins.slice(main.length);

  return (
    <>
      <p className="mb-2 text-sm text-mute"><Link href="/tracer" className="hover:text-acid">Wallet Tracer</Link> / {view.network.name}</p>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className={view.title ? "text-xl font-semibold" : "font-mono text-lg font-medium break-all"}>{view.title || view.address}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-3 text-sm text-mute">{view.title && <span className="font-mono text-[13px] break-all">{view.address}</span>}<Copy text={view.address} /><span>{plural(view.opened, "opened address", "opened addresses")}</span></p>
        </div>
        <span className="flex flex-wrap gap-2">
          <a className="btn" href={`${url}/export`}>Export CSV</a>
          {canDelete && <button type="button" className="btn" disabled={busy} onClick={() => { if (confirm("Delete this investigation, with its notes?")) void run(async () => { await send("DELETE", url); router.push("/tracer"); }); }}>Delete</button>}
        </span>
      </div>

      <form className="panel mb-4 flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(async () => { await send("POST", url, { action: "follow", direction: f.get("direction"), hops: Number(f.get("hops")), width: Number(f.get("width")) }); await load(); });
      }}>
        <label className="w-56"><span className="lbl">Follow the money</span><select name="direction" className="field"><option value="BACK">Back, to its source</option><option value="FORWARD">Forward, to where it went</option></select></label>
        <label className="w-24"><span className="lbl">Steps</span><select name="hops" className="field" defaultValue="2">{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label className="w-52"><span className="lbl">From each address, open the</span><select name="width" className="field" defaultValue="3">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 1 ? "largest one" : `${n} largest`}</option>)}</select></label>
        <button className="btn btn-main" disabled={busy || !!view.running}>{view.running ? "Following…" : "Follow"}</button>
        <label className="w-48 lg:ml-auto"><span className="lbl">Draw connections from</span><select className="field" value={min} onChange={(e) => setMin(Number(e.target.value))}>{AMOUNTS.map((n) => <option key={n} value={n}>{n ? money(String(n)) : "Any amount"}</option>)}</select></label>
        <p role="status" className="w-full text-sm empty:hidden">{error || lost ? <span className="text-bad">{error || lost}</span> : view.running ? <span className="break-all text-soft">{view.running}</span> : view.error ? <span className="text-warn">{view.error}</span> : null}</p>
      </form>

      <Panel title="Connections" flush className="mb-4" aside={<span className="flex flex-wrap gap-x-4 gap-y-1"><Key color="#6a9c00">Towards the wallet</Key><Key color="#3987e5">From the wallet onwards</Key><span>Wider line: more money</span><span>Dashed box: not opened, double click opens it</span></span>}>
        <TracerGraph view={view} selected={selected} onSelect={setSelected} onOpen={open} />
      </Panel>

      <div className="mb-4 grid items-start gap-4 xl:grid-cols-2">
        <Panel title="Where the money came from" aside="Share of what the wallet received">
          {view.partial && <p className="mb-3 text-sm text-warn">Not all the receipts of this wallet were read, so these shares are only of what was read.</p>}
          {view.origins.length ? <>
            <ul className="space-y-3">{main.map((o) => (
              <li key={`${o.address}${o.reason}`}>
                <div className="mb-1 flex items-start justify-between gap-3"><span className="min-w-0"><Address id={o.address} known={o.known} onSelect={setSelected} /></span><span className="shrink-0 font-medium">{o.share >= 0.001 ? `${(o.share * 100).toFixed(1)}%` : "<0.1%"}</span></div>
                <Meter value={o.share * 100} label={`Share of ${o.address}`} />
                <p className="mt-1 text-xs text-mute">{o.reason !== "MINED" && <b className="font-medium text-soft">{REASON[o.reason][0]}. </b>}{REASON[o.reason][1]} {o.path.length > 2 && `${o.path.length - 1} steps back, through ${o.path.slice(1, -1).map((a) => clip(a, 6, 4)).join(", ")}.`}</p>
              </li>))}</ul>
            {rest.length > 0 && <p className="mt-3 text-xs text-mute">And {rest.length} more, {(rest.reduce((s, o) => s + o.share, 0) * 100).toFixed(1)}% together.</p>}
            <p className="mt-4 border-t border-line pt-3 text-xs text-mute">Coins carry no mark. At each step back the share is divided among the earlier payers in proportion to what they had paid, at today&apos;s prices. It is an accounting convention, not proof of ownership.</p>
          </> : <Empty>The transfers of this address have not been read yet.</Empty>}
        </Panel>
        <Panel title="What was found" aside={plural(view.findings.length, "observation")}>
          {view.findings.length ? <ul className="max-h-[560px] divide-y divide-line overflow-y-auto">{view.findings.map((f, i) => (
            <li key={i} className="py-3 first:pt-0">
              <p className={`font-medium ${f.key === "SANCTIONED" ? "text-bad" : ""}`}>{f.key === "SANCTIONED" ? "! " : ""}{f.title}</p>
              <p className="text-sm"><Address id={f.address} known={view.nodes.find((n) => n.id === f.address)?.known ?? null} onSelect={setSelected} /></p>
              <p className="mt-1 text-sm break-words text-soft">{f.text}</p>
              {f.txs.length > 0 && <p className="mt-1 flex flex-wrap gap-x-3">{f.txs.map((t) => <TxLink key={t} base={explorer.tx} tx={t} />)}</p>}
            </li>))}</ul> : <Empty>No known pattern in what has been read.</Empty>}
          <p className="mt-3 border-t border-line pt-3 text-xs text-mute">These are patterns with possible ordinary explanations, not accusations. {view.ofac ? `Compared with ${int(view.ofac.count)} addresses of this network on the OFAC list, copied ${ago(view.ofac.at)}. Not being on it clears nobody.` : "The OFAC list has not been copied yet, so no address was compared with it."}</p>
        </Panel>
      </div>

      <section aria-label="Selected address" className="mb-4 space-y-4">{selectedAddress()}</section>
      <Notes key={view.id} view={view} url={url} />
    </>
  );

  function selectedAddress() {
    const special = selected === NEW_COINS;
    const names = new Map([...(about?.received.items ?? []), ...(about?.sent.items ?? [])].map((e) => [e.address, e.known]));
    const who = (id: string) => (id === selected ? <span className="text-mute">This address</span> : <Address id={id} known={names.get(id) ?? null} onSelect={setSelected} />);
    return (
      <>
        <Panel title={special ? "Newly mined coins" : <span className="font-mono text-sm break-all">{selected}</span>} aside={!special && <span className="flex flex-wrap items-center gap-3"><Copy text={selected} /><a className="hover:text-acid" href={explorer.address + selected} target="_blank" rel="noreferrer noopener">Public explorer ↗</a>{node?.wallet && <Link className="hover:text-acid" href={`/wallets/${node.wallet.id}`}>In the wallet database</Link>}</span>}>
          {!about ? <Empty>Loading…</Empty> : <>
            {about.known && <p className={`mb-3 ${about.known.kind === "SANCTIONED" ? "text-bad" : "text-warn"}`}>{about.known.name} <span className="text-xs text-mute">· according to {about.known.source}</span></p>}
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <Fact label="Received, today's value">{money(String(about.received.eur))}</Fact><Fact label="From">{plural(about.received.total, "address", "addresses")}</Fact>
              <Fact label="Sent, today's value">{money(String(about.sent.eur))}</Fact><Fact label="To">{plural(about.sent.total, "address", "addresses")}</Fact>
              <Fact label="First transfer read">{about.first ? day(at(about.first)) : "–"}</Fact><Fact label="Last transfer read">{about.last ? day(at(about.last)) : "–"}</Fact>
            </dl>
            {about.about && <p className="mt-3 text-xs text-mute">{plural(about.about.txsRead, "transaction")} read {ago(about.readAt)}. {about.about.complete ? "This is everything that the source lists." : "This is only a part of its history."} {about.about.notes.join(" ")}</p>}
            {!about.about && !special && <p className="mt-3 flex flex-wrap items-center gap-3 text-sm text-soft">{node?.state === "READING" ? "Its transfers are being read." : <>
              <span>{node?.error ? `It could not be read: ${node.error}` : "Only its transfers with the opened addresses are known."}</span>
              <button type="button" className="btn btn-main" disabled={busy} onClick={() => open(selected)}>{node?.error ? "Try again" : "Open this address"}</button></>}</p>}
          </>}
        </Panel>
        {about && <>
          <div className="grid items-start gap-4 xl:grid-cols-2">{([["Received from", about.received], ["Sent to", about.sent]] as const).map(([title, s]) => (
            <Panel key={title} title={title} aside={s.total > s.items.length ? `The ${s.items.length} largest of ${int(s.total)}` : int(s.total)} flush>
              {s.items.length ? <div className="max-h-[420px] overflow-auto"><table className="tbl tbl-tight"><thead><tr><th>Address</th><th className="num">Today&apos;s value</th><th>Amount</th><th className="num">Transfers</th><th>First and last</th></tr></thead><tbody>{s.items.map((e) => (
                <tr key={e.address}><td><Address id={e.address} known={e.known} onSelect={setSelected} /></td><td className="num font-medium">{e.shared && "≈ "}{worth(e)}</td><td className="max-w-56 text-soft">{e.text}</td><td className="num">{int(e.count)}</td><td className="whitespace-nowrap text-soft">{day(at(e.first))}{e.first !== e.last && <span className="block">{day(at(e.last))}</span>}</td></tr>))}</tbody></table></div> : <Empty>None in what was read.</Empty>}
            </Panel>))}</div>
          {about.about && about.about.together.length > 0 && <Panel title="Signed together with" aside="Addresses that shared the inputs of a transaction">
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">{about.about.together.slice(0, 30).map((t) => <li key={t.address} className="flex justify-between gap-3"><Address id={t.address} known={null} onSelect={setSelected} /><span className="text-xs text-mute">{plural(t.txs, "transaction")}</span></li>)}</ul>
            <p className="mt-3 text-xs text-mute">{about.about.together.length > 30 && `And ${about.about.together.length - 30} more. `}Often the same person or service, but not always.</p>
          </Panel>}
          <Panel title="Transfers" aside={about.transfers.total > about.transfers.items.length ? `The latest ${about.transfers.items.length} of ${int(about.transfers.total)}. The CSV has all of them` : int(about.transfers.total)} flush>
            {about.transfers.items.length ? <div className="max-h-[520px] overflow-auto"><table className="tbl"><thead><tr><th>Date</th><th>From</th><th>To</th><th className="num">Amount</th><th className="num">Today&apos;s value</th><th>Transaction</th></tr></thead><tbody>{about.transfers.items.map((t, i) => (
              <tr key={i}><td className="whitespace-nowrap">{stamp(at(t.at))}</td><td>{who(t.from)}</td><td>{who(t.to)}</td><td className="num">{t.shared && "≈ "}{t.text}</td><td className="num">{t.eur === null ? "–" : money(String(t.eur))}</td>
                <td><TxLink base={explorer.tx} tx={t.tx} />{t.mixed && <span className="block text-xs text-warn">CoinJoin shape</span>}{t.kind === "INTERNAL" && <span className="block text-xs text-mute">Through a contract</span>}</td></tr>))}</tbody></table></div> : <Empty>No transfer in what was read.</Empty>}
            <p className="border-t border-line px-4 py-3 text-xs text-mute">≈ The transaction had several senders. Each gets a part in proportion to what it put in.</p>
          </Panel>
        </>}
      </>
    );
  }
}

function Notes({ view, url }: { view: TraceView; url: string }) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <Panel title="Title and notes">
      <form className="space-y-3" onChange={() => setSaved(false)} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(() => send("PATCH", url, { title: f.get("title"), notes: f.get("notes") })).then(setSaved); }}>
        <label className="block max-w-xl"><span className="lbl">Title</span><input name="title" maxLength={120} defaultValue={view.title} className="field" /></label>
        <label className="block"><span className="lbl">Notes</span><textarea name="notes" maxLength={20000} defaultValue={view.notes} rows={5} className="field py-2" style={{ height: "auto" }} /></label>
        <p className="flex items-center gap-3"><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button><span role="status" className={`text-xs ${error ? "text-bad" : "text-soft"}`}>{error || (saved && "Saved")}</span></p>
      </form>
    </Panel>
  );
}
