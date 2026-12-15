/** Reads the sources and returns records. Writing them is store.ts's job, so this can run without a database. */
import { ProviderRejected, type HttpClient } from "../providers/client";
import { parseBitcoinCore, parseGithub, parseHibp, parseNvd, type Finding, type GhAdvisory, type HibpBreach, type Incident, type NvdPage } from "./parse";
import { NVD_TERMS, PACKAGES, type VULNERABILITY_SOURCES } from "./sources";

export interface TextSource { text(url: string): Promise<string> }
export type Clients = { nvd: HttpClient; github: HttpClient; bitcoinCore: TextSource };
type Read = { items: Finding[]; received: number; warning?: string };
const PER_PAGE = 100;

export const readers: Record<(typeof VULNERABILITY_SOURCES)[number], (c: Clients, stopped?: () => boolean) => Promise<Read>> = {
  "bitcoin-core": async ({ bitcoinCore }) => { const items = parseBitcoinCore(await bitcoinCore.text("https://bitcoincore.org/en/security-advisories/")); return { items, received: items.length }; },
  electrum: async ({ github }) => {
    const list = await github.get<GhAdvisory[]>(`https://api.github.com/repos/spesmilo/electrum/security-advisories?per_page=${PER_PAGE}`);
    if (!Array.isArray(list)) throw new Error("GitHub: the Electrum list has an unexpected format");
    return { items: parseGithub(list, { source: "electrum", category: "WALLET_SOFTWARE", software: "Electrum" }), received: list.length, ...full(list.length) };
  },
  "github-advisories": async ({ github }, stopped = () => false) => {
    const out: Read = { items: [], received: 0 };
    for (const { names } of PACKAGES) {
      if (stopped()) throw new Error("Stopped before the end");
      const list = await github.get<GhAdvisory[]>(`https://api.github.com/advisories?type=reviewed&per_page=${PER_PAGE}&affects=${names.map(encodeURIComponent).join(",")}`);
      if (!Array.isArray(list)) throw new Error("GitHub: the list of advisories has an unexpected format");
      out.received += list.length;
      out.items.push(...parseGithub(list));
      Object.assign(out, full(list.length));
    }
    return out;
  },
  nvd: async ({ nvd }, stopped = () => false) => {
    const out: Read = { items: [], received: 0 };
    for (const term of NVD_TERMS) for (let start = 0, total = 1; start < total;) {
      if (stopped()) throw new Error("Stopped before the end");
      const page = await nvd.get<NvdPage>(`https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(term)}&resultsPerPage=2000${start ? `&startIndex=${start}` : ""}`);
      if (!Array.isArray(page?.vulnerabilities)) throw new Error("NVD: the answer has an unexpected format");
      out.received += page.vulnerabilities.length;
      out.items.push(...parseNvd(page));
      total = page.totalResults;
      start += page.vulnerabilities.length || total;
    }
    return out;
  },
};
/** The link to the next page travels in a header that the client does not give. Nobody should believe that a cut list is whole. */
const full = (n: number) => (n === PER_PAGE ? { warning: `Only the newest ${PER_PAGE} advisories of one request were read` } : {});

export async function readIncidents(hibp: HttpClient): Promise<{ items: Incident[]; received: number }> {
  const list = await hibp.get<HibpBreach[]>("https://haveibeenpwned.com/api/v3/breaches");
  if (!Array.isArray(list)) throw new ProviderRejected("hibp: the catalogue has an unexpected format", 502);
  return { items: parseHibp(list), received: list.length };
}
