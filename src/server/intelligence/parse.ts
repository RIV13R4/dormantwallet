/** From published records to ours. No network and no database here: everything can be checked with saved answers. */
import { PACKAGES, VULNERABILITY_SOURCES, type INCIDENT_CATEGORIES, type VULN_CATEGORIES } from "./sources";

type Category = keyof typeof VULN_CATEGORIES;
export type Finding = {
  identifier: string;
  /** Other names of the same finding, so that it is recognised when a CVE is assigned later. */
  aliases: string[];
  source: (typeof VULNERABILITY_SOURCES)[number];
  title: string; description: string; affectedSoftware: string; affectedVersions: string | null; fixedIn: string | null;
  severity: string | null; cvss: string | null; category: Category; publishedAt: Date; modifiedAt: Date | null;
  evidenceUrl: string; references: string[]; confidence: "MEDIUM" | "HIGH";
};
export type Incident = {
  name: string; organisation: string; technology: string | null; description: string; impact: string | null; remediation: string | null;
  category: keyof typeof INCIDENT_CATEGORIES; publishedAt: Date; sourceUrl: string; references: string[]; confidence: "MEDIUM" | "HIGH";
};

/** NVD writes UTC without saying so. Left alone, it would be read as local time. */
const utc = (s: string) => new Date(/(Z|[+-]\d\d:\d\d)$/.test(s) ? s : `${s}Z`);
const uniq = <T>(a: T[]) => [...new Set(a)];
/** Published links end up in pages: nothing but the web. */
export const links = (a: (string | null | undefined)[]) => uniq(a.filter((u): u is string => !!u && /^https?:\/\/[^\s]+$/i.test(u))).slice(0, 40);
const firstSentence = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); const one = /^.{20,180}?[.!?](?=\s+[A-Z]|$)/.exec(t)?.[0] ?? t; return one.length > 180 ? `${one.slice(0, 177)}…` : one; };

/* ---- What counts as wallet software ---- */

/** Named in the description. Ambiguous names need a second word: "Ledger" alone would let accounting programs in. */
const SOFTWARE: [name: string, category: Category, pattern: RegExp][] = [
  ["Bitcoin Core", "NODE", /\bbitcoin core\b|\bbitcoin-?qt\b|\bbitcoind\b|\bwxbitcoin\b|\bbitcoin knots\b/i],
  ["btcd", "NODE", /\bbtcd\b/i], ["go-ethereum", "NODE", /\bgo[- ]ethereum\b|\bgeth\b/i],
  ["Trezor", "HARDWARE", /\btrezor\b/i], ["Ledger", "HARDWARE", /\bledger (nano|blue|live|hardware|wallet|device)/i], ["KeepKey", "HARDWARE", /\bkeepkey\b/i], ["Coldcard", "HARDWARE", /\bcoldcard\b/i], ["BitBox", "HARDWARE", /\bbitbox\b/i],
  ["Electrum", "WALLET_SOFTWARE", /\belectrum\b/i], ["MetaMask", "WALLET_SOFTWARE", /\bmetamask\b/i], ["Trust Wallet", "WALLET_SOFTWARE", /\btrust wallet\b/i], ["MultiBit", "WALLET_SOFTWARE", /\bmultibit\b/i],
  ["Libbitcoin", "LIBRARY", /\blibbitcoin\b/i], ["bitcoinj", "LIBRARY", /\bbitcoinj\b/i], ["BitcoinJS", "LIBRARY", /\bbitcoinjs\b/i], ["secp256k1", "LIBRARY", /\bsecp256k1\b/i],
  ["Wallet recovery phrases", "LIBRARY", /\bBIP-?39\b/i], ["Hardware wallet", "HARDWARE", /\bhardware wallets?\b/i],
  ["Cryptocurrency wallet", "WALLET_SOFTWARE", /\bwallet signing\b|\b(crypto(-?currency)?|bitcoin|ethereum|monero|litecoin|dogecoin|zcash|solana|tron) wallets?\b/i],
];
/** Same words, another subject. */
const UNRELATED: [reason: string, pattern: RegExp][] = [
  ["a smart contract, not a wallet", /smart contract implementation|\bEthereum (ERC-?20 )?token\b|\bERC-?20\b/i],
  ["another program that shows or stores wallet addresses", /wallet (detail view|handler)|\bdonation\b/i],
  ["a website plugin", /\bwordpress\b|\bplugin for (woocommerce|joomla|drupal)\b|\bwoocommerce\b/i],
  ["a hijacked or fake package of something else", /publishing account|trojan horse|typosquat|malicious (package|code was|version)/i],
  ["a demo website script", /\b(campcodes|sourcecodester|code-projects|phpgurukul|itsourcecode|codeastro)\b/i],
];

/** Our own label, by the words of the text. The software decides when the text says nothing more specific. */
function categorise(text: string, fallback: Category): Category {
  if (/random[- ]?(number|ness|ly)|\brng\b|\bprng\b|\bentropy\b|predictable (seed|key|mnemonic|nonce)|mt19937|mersenne/i.test(text)) return "RANDOMNESS";
  if (/wallet\.dat|\bdumpwallet\b|\bbackups?\b|(seed|recovery) phrase/i.test(text)) return "BACKUP";
  return fallback;
}

/* ---- NVD ---- */

type CpeMatch = { vulnerable: boolean; criteria: string; versionStartIncluding?: string; versionStartExcluding?: string; versionEndIncluding?: string; versionEndExcluding?: string };
type Metric = { type: string; baseSeverity?: string; cvssData: { version: string; baseScore: number; baseSeverity?: string } };
export type NvdCve = {
  id: string; published: string; lastModified: string; vulnStatus: string; descriptions: { lang: string; value: string }[]; metrics?: Record<string, unknown>;
  affected?: { affectedData?: { vendor?: string; product?: string; versions?: { version?: string; lessThan?: string; lessThanOrEqual?: string; status?: string }[] }[] }[];
  configurations?: { nodes: { cpeMatch?: CpeMatch[] }[] }[]; references?: { url: string }[];
};
export type NvdPage = { totalResults: number; startIndex: number; resultsPerPage: number; vulnerabilities: { cve: NvdCve }[] };

/** The main score of the record, newest common standard first. The version goes with it: 5.0 is not the same in CVSS 2 and 3. */
function nvdScore(metrics: NvdCve["metrics"]): Pick<Finding, "severity" | "cvss"> {
  for (const key of ["cvssMetricV31", "cvssMetricV30", "cvssMetricV40", "cvssMetricV2"]) {
    const list = (metrics?.[key] ?? []) as Metric[];
    const m = list.find((x) => x.type === "Primary") ?? list[0];
    if (m) { const name = m.cvssData.baseSeverity ?? m.baseSeverity; return { severity: name ? `${name.toUpperCase()} (CVSS ${m.cvssData.version})` : null, cvss: String(m.cvssData.baseScore) }; }
  }
  return { severity: null, cvss: null };
}

/** "cpe:2.3:a:bitcoin:bitcoin_core:0.18.0:rc1:..." A colon inside a field is written "\:". */
const cpe = (criteria: string) => { const p = criteria.split(/(?<!\\):/).map((x) => x.replace(/\\(.)/g, "$1")); return { product: (p[4] ?? "").replace(/_/g, " "), version: [p[5], p[6]].filter((v) => v && v !== "*" && v !== "-").join(" ") }; };

function nvdVersions(c: NvdCve): Pick<Finding, "affectedVersions" | "fixedIn"> & { products: string[] } {
  const matches = (c.configurations ?? []).flatMap((x) => x.nodes.flatMap((n) => n.cpeMatch ?? [])).filter((m) => m.vulnerable).map((m) => ({ ...m, ...cpe(m.criteria) }));
  const products = uniq(matches.map((m) => m.product));
  const label = (product: string, text: string) => (products.length > 1 ? `${product} ${text}` : text);
  const ranges = uniq(matches.map((m) => {
    const limits = [m.versionStartIncluding && `>= ${m.versionStartIncluding}`, m.versionStartExcluding && `> ${m.versionStartExcluding}`, m.versionEndIncluding && `<= ${m.versionEndIncluding}`, m.versionEndExcluding && `< ${m.versionEndExcluding}`].filter(Boolean);
    const text = limits.join(", ") || m.version;
    return text && label(m.product, text);
  }).filter((x): x is string => !!x));
  const fixed = uniq(matches.filter((m) => m.versionEndExcluding).map((m) => label(m.product, m.versionEndExcluding!)));
  if (products.length) return { products, affectedVersions: ranges.join("; ") || null, fixedIn: fixed.join("; ") || null };
  // Not analysed by NVD yet: what the organisation that assigned the CVE declared, if anything.
  const declared = (c.affected ?? []).flatMap((a) => a.affectedData ?? []).filter((d) => d.product && !/^n\/a$/i.test(d.product));
  const names = uniq(declared.map((d) => d.product!.replace(/_/g, " ")));
  const versions = declared.flatMap((d) => (d.versions ?? []).filter((v) => v.status === "affected" && !/^(n\/a|unspecified)$/i.test(v.version ?? "n/a")).map((v) => {
    // With an upper limit the version is where the range begins. "*" means that there is no upper limit.
    const until = [v.lessThan && v.lessThan !== "*" && `< ${v.lessThan}`, v.lessThanOrEqual && v.lessThanOrEqual !== "*" && `<= ${v.lessThanOrEqual}`], from = v.version !== "0" && (v.lessThan || v.lessThanOrEqual ? `>= ${v.version}` : v.version);
    const range = [from, ...until].filter(Boolean).join(", ");
    return range && names.length > 1 ? `${d.product!.replace(/_/g, " ")} ${range}` : range;
  }));
  return { products: names, affectedVersions: uniq(versions.filter(Boolean)).join("; ") || null, fixedIn: null };
}

/** Why a record is kept or left out. */
export function judgeNvd(c: NvdCve): { software: string; category: Category } | { reason: string } {
  if (c.vulnStatus === "Rejected") return { reason: "rejected by its publisher" };
  const text = c.descriptions.find((d) => d.lang === "en")?.value ?? "";
  const unrelated = UNRELATED.find(([, p]) => p.test(text));
  if (unrelated) return { reason: unrelated[0] };
  const hit = SOFTWARE.find(([, , p]) => p.test(text));
  return hit ? { software: hit[0], category: hit[1] } : { reason: "names no wallet software" };
}

export function parseNvd(page: NvdPage): Finding[] {
  return page.vulnerabilities.flatMap(({ cve: c }) => {
    const j = judgeNvd(c);
    if ("reason" in j) return [];
    const description = c.descriptions.find((d) => d.lang === "en")!.value;
    const { products, ...versions } = nvdVersions(c);
    return [{
      identifier: c.id, aliases: [], source: "nvd" as const, title: firstSentence(description), description, affectedSoftware: products.slice(0, 8).join(", ") || j.software, ...versions, ...nvdScore(c.metrics),
      category: categorise(description, j.category), publishedAt: utc(c.published), modifiedAt: utc(c.lastModified), evidenceUrl: `https://nvd.nist.gov/vuln/detail/${c.id}`, references: links((c.references ?? []).map((r) => r.url)),
      confidence: /^(Analyzed|Modified)$/.test(c.vulnStatus) ? "HIGH" as const : "MEDIUM" as const,
    }];
  });
}

/* ---- GitHub: the general database and the advisories of one project ---- */

type GhScore = { vector_string: string | null; score: number | null } | null | undefined;
export type GhAdvisory = {
  ghsa_id: string; cve_id: string | null; html_url: string; summary: string; description: string | null; severity: string | null; published_at: string; updated_at: string | null; withdrawn_at: string | null;
  references?: string[]; cvss_severities?: { cvss_v3?: GhScore; cvss_v4?: GhScore } | null;
  vulnerabilities?: { package: { ecosystem: string; name: string } | null; vulnerable_version_range: string | null; first_patched_version?: string | null; patched_versions?: string | null }[] | null;
};
const CATEGORY_OF = new Map(PACKAGES.flatMap((p) => p.names.map((n) => [n.toLowerCase(), p.category] as const)));

const band = (n: number) => (n >= 9 ? "critical" : n >= 7 ? "high" : n >= 4 ? "medium" : "low");
/**
 * A score without its vector is a placeholder: GitHub sends 0 when there is none. With two scores, the word
 * published next to them belongs to one only: that is the one to show.
 */
function ghScore(a: GhAdvisory): Pick<Finding, "severity" | "cvss"> {
  const scores = [a.cvss_severities?.cvss_v3, a.cvss_severities?.cvss_v4].filter((s) => s?.vector_string && s.score);
  const s = scores.find((x) => band(x!.score!) === a.severity) ?? scores[0];
  const name = a.severity && a.severity !== "unknown" ? a.severity.toUpperCase() : null;
  return { cvss: s ? String(s.score) : null, severity: name && s ? `${name} (CVSS ${/^CVSS:([\d.]+)/.exec(s.vector_string!)?.[1] ?? "3"})` : name };
}

/** Advisories come with demonstration code, and some print private keys made for it. Neither is kept: the link leads to the original. */
export const withoutExamples = (s: string) => s.replace(/^[ \t]*(```+|~~~+)[\s\S]*?(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gm, "[Example code left out: see the source]").replace(/(?<![0-9a-z])(?:0x)?[0-9a-f]{64,}(?![0-9a-z])/gi, "[value left out]").trim();

/** `official`: read from the project's own repository, so every advisory is about it. */
export function parseGithub(list: GhAdvisory[], official?: { source: "electrum"; category: Category; software: string }): Finding[] {
  return list.flatMap((a) => {
    const rows = (a.vulnerabilities ?? []).filter((v) => official || CATEGORY_OF.has(v.package?.name.toLowerCase() ?? ""));
    if (a.withdrawn_at || !a.published_at || !rows.length || !links([a.html_url]).length) return [];
    const names = uniq(rows.map((v) => v.package?.name ?? ""));
    const text = (v: string, name?: string) => (names.length > 1 ? `${name} ${v}` : v);
    const description = a.description?.trim() || a.summary;
    return [{
      identifier: a.cve_id ?? a.ghsa_id, aliases: a.cve_id ? [a.ghsa_id] : [], source: official?.source ?? "github-advisories" as const, title: a.summary, description: withoutExamples(description),
      affectedSoftware: official?.software ?? uniq(rows.map((v) => `${v.package!.name} (${v.package!.ecosystem})`)).join(", "),
      affectedVersions: uniq(rows.flatMap((v) => (v.vulnerable_version_range ? [text(v.vulnerable_version_range, v.package?.name)] : []))).join("; ") || null,
      fixedIn: uniq(rows.flatMap((v) => { const f = v.first_patched_version ?? v.patched_versions; return f ? [text(f, v.package?.name)] : []; })).join("; ") || null,
      ...ghScore(a), category: categorise(`${a.summary} ${description}`, official?.category ?? CATEGORY_OF.get(names[0].toLowerCase()) ?? "OTHER"),
      publishedAt: utc(a.published_at), modifiedAt: a.updated_at ? utc(a.updated_at) : null, evidenceUrl: a.html_url, references: links(a.references ?? []), confidence: "HIGH" as const,
    }];
  });
}

/* ---- bitcoincore.org ---- */

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** Text of an HTML fragment. What comes out is always shown as text, never as HTML. */
export const plainText = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] !== "#") return ENTITY[e.toLowerCase()] ?? m;
  const n = Number(e[1].toLowerCase() === "x" ? `0${e.slice(1)}` : e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : m; // One bad character must not stop the reading of a whole source.
}).replace(/\s+/g, " ").trim();

export function parseBitcoinCore(html: string): Finding[] {
  const found = [...html.matchAll(/<article>\s*<h2><a href="(\/en\/(\d{4})\/(\d\d)\/(\d\d)\/[\w-]+\/)"[^>]*>([\s\S]*?)<\/a><\/h2>([\s\S]*?)<\/article>/g)].map(([, path, y, m, d, heading, body]): Finding => {
    const title = plainText(heading), excerpt = plainText(body), url = `https://bitcoincore.org${path}`;
    const cve = /CVE-\d{4}-\d{4,}/.exec(title)?.[0];
    const own = `bitcoincore.org${path}`;
    return { identifier: cve ?? own, aliases: cve ? [own] : [], source: "bitcoin-core", title, description: excerpt || title, affectedSoftware: "Bitcoin Core", affectedVersions: null, fixedIn: null, severity: null, cvss: null,
      category: categorise(`${title} ${excerpt}`, "NODE"), publishedAt: new Date(`${y}-${m}-${d}T00:00:00Z`), modifiedAt: null, evidenceUrl: url, references: [], confidence: "HIGH" };
  });
  if (!found.length) throw new Error("bitcoincore.org: no advisory found in the page. Its layout has probably changed");
  return found;
}

/* ---- The same finding in several places ---- */

const SHORT = { "bitcoin-core": "bitcoincore.org", electrum: "Electrum", "github-advisories": "GitHub", nvd: "NVD" } as const;
const rank = (f: Finding) => VULNERABILITY_SOURCES.indexOf(f.source);
/** One record per finding. The project's own advisory leads, then GitHub, then NVD; what the first lacks comes from the next. Same input, same output. */
export function mergeFindings(all: Finding[]): Finding[] {
  const main = new Map(all.flatMap((f) => f.aliases.map((a) => [a, f.identifier] as const)));
  // A project publishes its advisory and the CVE comes later, pointing at it. Accepted only when a single CVE does.
  for (const f of all) if (!f.identifier.startsWith("CVE-") && !main.has(f.identifier)) {
    const citing = uniq(all.filter((x) => x.identifier.startsWith("CVE-") && x.references.includes(f.evidenceUrl)).map((x) => x.identifier));
    if (citing.length === 1) main.set(f.identifier, citing[0]);
  }
  const groups = new Map<string, Finding[]>();
  for (const f of all) { const id = main.get(f.identifier) ?? f.identifier; groups.set(id, [...(groups.get(id) ?? []), f]); }
  return [...groups].map(([identifier, unsorted]) => {
    const list = unsorted.sort((a, b) => rank(a) - rank(b));
    const [first] = list;
    // What another source says is marked with its name: the record cites the first one, which never published it.
    const versions = (k: "affectedVersions" | "fixedIn") => { const f = list.find((x) => x[k] !== null); return f ? (f.source === first.source ? f[k] : `${f[k]} (${SHORT[f.source]})`) : null; };
    const scored = list.find((f) => f.cvss) ?? list.find((f) => f.severity); // Severity and score always from the same place.
    const severity = scored && scored.source !== first.source ? (scored.severity?.endsWith(")") ? scored.severity.replace(/\)$/, `, ${SHORT[scored.source]})`) : `${scored.severity ?? ""} (${SHORT[scored.source]})`.trim()) : scored?.severity ?? null;
    // The Bitcoin Core page only gives an extract, so the NVD text goes below it, named as such.
    const nvd = first.source === "bitcoin-core" && list.find((f) => f.source === "nvd");
    return {
      ...first, identifier, aliases: uniq([...list.flatMap((f) => f.aliases), ...list.map((f) => f.identifier)]).filter((a) => a !== identifier).sort(),
      description: nvd ? `${first.description}\n\nNVD: ${nvd.description}` : first.description,
      affectedVersions: versions("affectedVersions"), fixedIn: versions("fixedIn"), modifiedAt: list.find((f) => f.modifiedAt)?.modifiedAt ?? null, severity, cvss: scored?.cvss ?? null,
      category: list.find((f) => f.category === "RANDOMNESS" || f.category === "BACKUP")?.category ?? first.category,
      references: links([...list.slice(1).map((f) => f.evidenceUrl), ...list.flatMap((f) => f.references)]).filter((u) => u !== first.evidenceUrl),
    };
  });
}

/* ---- Have I Been Pwned: the list of breaches ---- */

export type HibpBreach = {
  Name: string; Title: string; BreachDate: string; AddedDate: string; PwnCount: number; Description: string; DisclosureUrl: string | null; DataClasses: string[];
  IsVerified: boolean; IsFabricated: boolean; IsSensitive: boolean; IsRetired: boolean; IsSpamList: boolean; IsMalware: boolean; IsStealerLog?: boolean;
};
/** What the organisation is, in the words of the catalogue. The kinds of data leaked do not count: any shop can store a wallet address. */
const CRYPTO = String.raw`(?:crypto(?:[- ]?currency)?|bitcoin|ethereum|blockchain|digital (?:asset|currency))`;
const ORGANISATION = new RegExp(String.raw`\b${CRYPTO}(?: [\w&-]+){0,2} (?:exchange|wallet|brokerage|broker|custodian|investment platform|trading platform|lending platform|taxes service|payments?|forum)\b|\bhardware (?:crypto )?wallet\b|\bplatform Ethereum\b`, "i");
/** A dump that merely appeared on a forum about bitcoin. */
const ELSEWHERE = /\b(posted|appeared|published|shared|traded|sold)\b[^.]*\b(bitcoin|crypto)\b[^.]*\bforum\b/i;

export function judgeBreach(b: HibpBreach): string | null {
  if (!b.IsVerified || b.IsFabricated) return "not verified by the catalogue";
  if (b.IsRetired || b.IsSpamList || b.IsMalware || b.IsStealerLog || b.IsSensitive) return "not a breach of one organisation, or a sensitive or retired entry";
  // The first sentence says who was breached. Later ones mention wallets and crypto for other reasons.
  const text = /^.*?[.](?=\s|$)/.exec(plainText(b.Description))?.[0] ?? "";
  return ORGANISATION.test(text) && !ELSEWHERE.test(text) ? null : "not a cryptocurrency organisation";
}

const count = new Intl.NumberFormat("en-GB");
export function parseHibp(list: HibpBreach[]): Incident[] {
  return list.filter((b) => !judgeBreach(b)).map((b) => ({
    // Neutral on purpose: some entries say that the claim about the company turned out to be false.
    name: `${b.Title} (Have I Been Pwned, ${b.BreachDate})`, organisation: b.Title, technology: null, description: plainText(b.Description),
    impact: `${count.format(b.PwnCount)} accounts. Kinds of data exposed: ${b.DataClasses.join(", ").toLowerCase()}. Added to the catalogue on ${b.AddedDate.slice(0, 10)}.`, remediation: null,
    category: "DATABASE_LEAK" as const, publishedAt: new Date(`${b.BreachDate}T00:00:00Z`), sourceUrl: `https://haveibeenpwned.com/Breach/${encodeURIComponent(b.Name)}`,
    // The links inside the description are left out: they are not under our control and could lead to the data. The notice of the affected company is safe.
    references: links([b.DisclosureUrl]), confidence: "HIGH" as const,
  }));
}
