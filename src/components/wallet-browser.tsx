import Link from "next/link";
import { WalletTable } from "@/components/wallet-table";
import { CLASS_NAME, int, money } from "@/lib/format";
import { NETWORKS } from "@/networks";
import { CLASSES, listWallets, walletQuery } from "@/server/services/wallets";
import { getSettings } from "@/server/settings";

const BUILT = NETWORKS.filter((n) => n.implemented);
const UTXO = new Intl.ListFormat("en-GB").format(BUILT.filter((n) => n.model === "UTXO").map((n) => n.name));
const TOKENS = [...new Set(BUILT.flatMap((n) => n.tokens.map((t) => t.symbol)))];
export type Search = Promise<Record<string, string | string[] | undefined>>;

/** Filter form (plain GET, so every view has its own address), results and pages. */
export async function WalletBrowser({ path, search, fixed = {} }: { path: string; search: Search; fixed?: Record<string, string> }) {
  const raw = await search;
  const given = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v ?? ""]));
  const s = await getSettings();
  const start = Object.keys(given).length ? given : { minEur: String(s.minBalanceEur), minYears: path === "/wallets" ? String(s.minInactiveYears) : "" };
  const parsed = walletQuery.safeParse({ ...start, ...fixed });
  const f = parsed.success ? parsed.data : walletQuery.parse(fixed);
  const r = await listWallets(f);
  const pages = Math.min(2000, Math.max(1, Math.ceil(r.total / r.size)));
  const link = (change: Record<string, string>) => `${path}?${new URLSearchParams(Object.entries({ ...start, ...change }).filter(([, v]) => v !== ""))}`;
  const val = (k: string) => (start as Record<string, string>)[k] ?? "";
  const Field = ({ k, label, type = "number", hint }: { k: string; label: string; type?: string; hint?: string }) => <label><span className="lbl">{label}</span><input name={k} type={type} min={type === "number" ? 0 : undefined} step="any" defaultValue={val(k)} placeholder={hint} className="field" /></label>;
  const Select = ({ k, label, options }: { k: string; label: string; options: [string, string][] }) => <label><span className="lbl">{label}</span><select name={k} defaultValue={val(k)} className="field">{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
  return (
    <>
      <form key={link({})} action={path} className="panel mb-4 p-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <label className="col-span-2"><span className="lbl">Address, or how it starts</span><input name="q" defaultValue={val("q")} className="field font-mono" spellCheck={false} autoComplete="off" /></label>
          <Select k="network" label="Network" options={[["", "All"], ...BUILT.map((n): [string, string] => [n.key, n.name])]} />
          <Select k="basis" label="Measure by" options={[["spend", "Last spend"], ["any", "Any movement"]]} />
          {!fixed.class && <Select k="class" label="Class" options={[["", "All"], ...CLASSES.map((c): [string, string] => [c, CLASS_NAME[c]])]} />}
          <Field k="minYears" label="Inactive for (years)" />
          <Field k="minEur" label="Minimum (€)" /><Field k="maxEur" label="Maximum (€)" hint="No limit" />
        </div>
        <details className="mt-3" open={["status", "minTx", "maxTx", "minScore", "minReceivedEur", "maxReceivedEur", "incomingBefore", "outgoingBefore", "firstBefore", "confidence", "token", "neverSpent", "special"].some((k) => val(k) !== "" && val(k) !== "assessed")}>
          <summary className="text-sm text-soft hover:text-ink">More filters</summary>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Select k="status" label="Show" options={[["assessed", "Analysed wallets"], ["funded", "Any with a balance"], ["all", "Every address"]]} />
            <Field k="minTx" label="Minimum transactions" /><Field k="maxTx" label="Maximum transactions" /><Field k="minScore" label="Minimum score" />
            <Select k="confidence" label="Confidence" options={[["", "Any"], ["HIGH", "High"], ["MEDIUM,HIGH", "Medium or high"]]} />
            <Select k="token" label="Holds token" options={[["", "Any"], ...TOKENS.map((t): [string, string] => [t, t])]} />
            <Field k="firstBefore" label="First used before" type="date" /><Field k="incomingBefore" label="Last received before" type="date" /><Field k="outgoingBefore" label="Last spend before" type="date" />
            <Field k="minReceivedEur" label="Minimum total received (€, value at today's price)" /><Field k="maxReceivedEur" label="Maximum total received (€, value at today's price)" hint="No limit" />
            <label className="flex items-center gap-2 self-end pb-1.5"><input type="checkbox" name="neverSpent" value="1" defaultChecked={f.neverSpent} className="size-4 accent-[#b5f22b]" />Never spent</label>
            <label className="flex items-center gap-2 self-end pb-1.5"><input type="checkbox" name="special" value="1" defaultChecked={f.special} className="size-4 accent-[#b5f22b]" />Include burn addresses</label>
          </div>
          <p className="mt-3 text-xs text-mute">Total received: everything the address ever received, valued at today&apos;s price and not at the price of each day. Only {UTXO} have this figure, so using it leaves the account networks out. Last spend before: wallets that never spent have no such date and are left out.</p>
        </details>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button className="btn btn-main">Apply filters</button><Link href={path} className="btn">Reset</Link>
          <a className="btn" href={`/api/wallets/export?${new URLSearchParams(Object.entries({ ...start, ...fixed }).filter(([, v]) => v !== ""))}`}>Export CSV</a>
          {!parsed.success && <p role="alert" className="text-sm text-bad">A filter has a value that cannot be used. Showing everything instead.</p>}
          <p className="ml-auto text-sm text-soft"><b className="text-ink">{int(r.total)}</b> wallets · {money(r.totalEur?.toFixed(), "EUR", true)}</p>
        </div>
      </form>
      <div className="panel overflow-x-auto"><WalletTable items={r.items} currency={s.currency} sort={{ current: f.sort, dir: f.dir, href: (k) => link({ sort: k, dir: f.sort === k && f.dir === "desc" ? "asc" : "desc", page: "" }) }} /></div>
      {pages > 1 && <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-3">{f.page > 1 && <Link className="btn" href={link({ page: String(f.page - 1) })}>Previous</Link>}<span className="text-sm text-soft">Page {f.page} of {int(pages)}</span>{f.page < pages && <Link className="btn" href={link({ page: String(f.page + 1) })}>Next</Link>}</nav>}
    </>
  );
}
