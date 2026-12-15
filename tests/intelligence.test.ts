import { beforeEach, describe, expect, it, vi } from "vitest";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { judgeBreach, judgeNvd, mergeFindings, parseBitcoinCore, parseGithub, parseHibp, parseNvd, plainText, withoutExamples, type GhAdvisory, type HibpBreach, type NvdCve } from "@/server/intelligence/parse";
import { CATALOGUE, INTELLIGENCE_PROVIDERS, NVD_TERMS, PACKAGES } from "@/server/intelligence/sources";
import { readers, readIncidents } from "@/server/intelligence/sync";
import { FakeClient, off } from "./fake";

/** Only what saveFindings and the writers of records need, kept in memory. */
type Row = Record<string, unknown> & { id: number };
const mem = vi.hoisted(() => ({ vulnerability: [] as Record<string, unknown>[], incident: [] as Record<string, unknown>[], links: [] as Record<string, unknown>[], wallets: [7n], audit: [] as Record<string, unknown>[] }));
vi.mock("@/server/db", async () => {
  const { Prisma } = await import("@prisma/client");
  const sources = ["bitcoin-core", "electrum", "github-advisories", "nvd", "hibp", "manual"];
  const full = (r: Record<string, unknown>) => ({ ...r, source: { key: sources[(r.sourceId as number) - 1] } });
  const table = (list: Record<string, unknown>[], key: string) => ({
    findMany: async ({ where }: { where: Record<string, { in: string[] }> }) => list.filter((r) => Object.entries(where).every(([k, v]) => (k === "source" ? r.sourceId !== 6 : v.in.includes(r[k] as string)))).map(full),
    findUnique: async ({ where }: { where: Record<string, unknown> }) => { const r = list.find((x) => Object.entries(where).every(([k, v]) => x[k] === v)); return r ? full(r) : null; },
    findFirst: async ({ where }: { where: Record<string, unknown> }) => list.find((x) => Object.entries(where).every(([k, v]) => (x[k] ?? null) === v)) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (key && list.some((x) => x[key] === data[key])) throw new Prisma.PrismaClientKnownRequestError("taken", { code: "P2002", clientVersion: "x" });
      const r = { id: list.length + 100, status: "UNREVIEWED", reviewNote: null, ...data, ...(data.cvss ? { cvss: new Prisma.Decimal(data.cvss as string) } : {}) }; list.push(r); return r;
    },
    update: async ({ where, data }: { where: { id: number }; data: object }) => Object.assign(list.find((x) => x.id === where.id)!, data),
    delete: async ({ where }: { where: { id: number } }) => list.splice(list.findIndex((x) => x.id === where.id), 1)[0],
  });
  return { db: {
    vulnerability: table(mem.vulnerability, "identifier"), securityIncident: table(mem.incident, "name"),
    walletRiskAssessment: { ...table(mem.links, ""), updateMany: async ({ where, data }: { where: Record<string, unknown>; data: object }) => mem.links.filter((l) => l.vulnerabilityId === where.vulnerabilityId).forEach((l) => Object.assign(l, data)) },
    auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => mem.audit.push(data) },
    wallet: { findUnique: async ({ where }: { where: { id: bigint } }) => (mem.wallets.includes(where.id) ? { id: where.id } : null) },
    $transaction: (all: Promise<unknown>[]) => Promise.all(all),
  } };
});
const { changes, keepKnown, saveFindings, saveIncidents } = await import("@/server/intelligence/store");
const { assessmentSchema, editVulnerability, evidenceStatus, evidenceUrl, incidentSchema, linkEvidence, looksSecret, reviewSchema, vulnerabilityQuery, vulnerabilitySchema, vulnerabilityWhere } = await import("@/server/intelligence/records");
const { severityKey, toMarkdown, period } = await import("@/server/intelligence/reports");
beforeEach(() => { mem.vulnerability.length = mem.incident.length = mem.links.length = mem.audit.length = 0; });

/* Made-up records in the format read from the live services. Identifiers with 9999x do not exist. */
const cve = (over: Partial<NvdCve> = {}, text = "Electrum before 9.9 does something. It is fixed."): NvdCve => ({ id: "CVE-2000-99990", published: "2020-03-16T20:15:12.423", lastModified: "2021-06-17T01:04:00.873", vulnStatus: "Analyzed", descriptions: [{ lang: "es", value: "Otro" }, { lang: "en", value: text }], references: [{ url: "https://example.org/a" }, { url: "javascript:alert(1)" }, { url: "https://example.org/a" }], ...over });
const page = (...c: NvdCve[]) => ({ totalResults: c.length, startIndex: 0, resultsPerPage: 2000, vulnerabilities: c.map((x) => ({ cve: x })) });
const metric = (version: string, baseScore: number, baseSeverity: string, type = "Primary") => ({ type, cvssData: { version, baseScore, baseSeverity } });
const advisory = (over: Partial<GhAdvisory> = {}): GhAdvisory => ({ ghsa_id: "GHSA-xxxx-xxxx-0001", cve_id: null, html_url: "https://github.com/advisories/GHSA-xxxx-xxxx-0001", summary: "Something in elliptic", description: "Text", severity: "high", published_at: "2022-01-02T03:04:05Z", updated_at: null, withdrawn_at: null, references: [], cvss_severities: null, vulnerabilities: [{ package: { ecosystem: "npm", name: "elliptic" }, vulnerable_version_range: "< 2.0", first_patched_version: "2.0" }], ...over });
const breach = (over: Partial<HibpBreach> = {}): HibpBreach => ({ Name: "Sample", Title: "Sample", BreachDate: "2019-05-06", AddedDate: "2020-01-02T00:00:00Z", PwnCount: 1234567, Description: 'In May 2019, the cryptocurrency exchange <a href="https://dump.example/leak">Sample suffered a data breach</a>. Data &amp; more.', DisclosureUrl: "https://example.org/notice", DataClasses: ["Email addresses"], IsVerified: true, IsFabricated: false, IsSensitive: false, IsRetired: false, IsSpamList: false, IsMalware: false, ...over });
const HTML = `<h2>Security Advisories</h2><li><a href="/en/2018/09/20/notice/">CVE-2000-99991</a></li>
<article>\n    <h2><a href="/en/2024/07/03/disclose-a/" title="x">CVE-2000-99991 - A &amp; B</a></h2>\n    <p>First <b>extract</b>.\n</p>\n  </article>
<article>\n    <h2><a href="/en/2024/10/08/disclose-no-id/" title="y">Disclosure without identifier</a></h2>\n  </article>`;

describe("NVD", () => {
  it("keeps the text and reads dates as UTC", () => {
    const [f] = parseNvd(page(cve()));
    expect(f).toMatchObject({ identifier: "CVE-2000-99990", title: "Electrum before 9.9 does something.", description: "Electrum before 9.9 does something. It is fixed.", affectedSoftware: "Electrum", affectedVersions: null, fixedIn: null, severity: null, cvss: null, references: ["https://example.org/a"], evidenceUrl: "https://nvd.nist.gov/vuln/detail/CVE-2000-99990" });
    expect(f.publishedAt.toISOString()).toBe("2020-03-16T20:15:12.423Z");
  });
  it("takes versions from the structured data only", () => {
    const configurations = [{ nodes: [{ cpeMatch: [
      { vulnerable: true, criteria: "cpe:2.3:a:electrum:electrum:*:*:*:*:*:*:*:*", versionStartIncluding: "1.0", versionEndExcluding: "2.0" }, { vulnerable: true, criteria: "cpe:2.3:a:electrum:electrum:3.0:rc1:*:*:*:*:*:*" },
      { vulnerable: false, criteria: "cpe:2.3:o:other:system:*:*:*:*:*:*:*:*" }] }] }];
    expect(parseNvd(page(cve({ configurations })))[0]).toMatchObject({ affectedSoftware: "electrum", affectedVersions: ">= 1.0, < 2.0; 3.0 rc1", fixedIn: "2.0" });
    const affected = [{ affectedData: [{ product: "n/a", versions: [{ version: "n/a", status: "affected" }] }, { product: "some_wallet", versions: [{ version: "0", lessThan: "1.2", status: "affected" }, { version: "1.3", status: "unaffected" }] }] }];
    expect(parseNvd(page(cve({ affected })))[0]).toMatchObject({ affectedSoftware: "some wallet", affectedVersions: "< 1.2", fixedIn: null });
  });
  it("says where a declared range begins and which product it belongs to", () => {
    const affected = [{ affectedData: [{ product: "a", versions: [{ version: "1.0", lessThan: "2.0", status: "affected" }, { version: "3.0", lessThan: "*", status: "affected" }] }, { product: "b", versions: [{ version: "0", lessThan: "9", status: "affected" }, { version: "10", status: "affected" }] }] }];
    expect(parseNvd(page(cve({ affected })))[0].affectedVersions).toBe("a >= 1.0, < 2.0; a >= 3.0; b < 9; b 10");
  });
  it("shows score, word and version of the same metric", () => {
    const metrics = { cvssMetricV2: [{ type: "Primary", baseSeverity: "MEDIUM", cvssData: { version: "2.0", baseScore: 5 } }], cvssMetricV31: [metric("3.1", 6.1, "MEDIUM", "Secondary"), metric("3.1", 7.5, "HIGH")], cvssMetricV40: [metric("4.0", 9.3, "CRITICAL")] };
    expect(parseNvd(page(cve({ metrics })))[0]).toMatchObject({ severity: "HIGH (CVSS 3.1)", cvss: "7.5" });
    expect(parseNvd(page(cve({ metrics: { cvssMetricV2: metrics.cvssMetricV2 } })))[0]).toMatchObject({ severity: "MEDIUM (CVSS 2.0)", cvss: "5" });
  });
  it("leaves out what is not wallet software, with a reason", () => {
    const why = (text: string, over = {}) => { const j = judgeNvd(cve(over, text)); return "reason" in j ? j.reason : j.software; };
    expect(why("The Ledger Nano S has a flaw")).toBe("Ledger");
    expect(why("A Hyperledger or general ledger program has a flaw")).toBe("names no wallet software");
    expect(why("The Bitcoin wallet plugin for WordPress has a flaw")).toBe("a website plugin");
    expect(why("The npm publishing account was taken over to steal from MetaMask")).toBe("a hijacked or fake package of something else");
    expect(why("The mint function of a smart contract implementation for X, an Ethereum wallet token")).toBe("a smart contract, not a wallet");
    expect(why("Bitcoin Core", { vulnStatus: "Rejected" })).toBe("rejected by its publisher");
  });
  it("labels the subject by the words of the text", () => {
    const of = (t: string) => parseNvd(page(cve({}, t)))[0].category;
    expect([of("Trezor uses a predictable seed"), of("Bitcoin Core writes wallet.dat anywhere"), of("Bitcoin Core stops"), of("Trezor fails")]).toEqual(["RANDOMNESS", "BACKUP", "NODE", "HARDWARE"]);
  });
});

describe("GitHub", () => {
  it("keeps listed packages and skips withdrawn advisories", () => {
    expect(parseGithub([advisory(), advisory({ withdrawn_at: "2023-01-01T00:00:00Z" }), advisory({ vulnerabilities: [{ package: { ecosystem: "npm", name: "something-else" }, vulnerable_version_range: "< 1" }] })])).toHaveLength(1);
    expect(parseGithub([advisory()])[0]).toMatchObject({ identifier: "GHSA-xxxx-xxxx-0001", affectedSoftware: "elliptic (npm)", affectedVersions: "< 2.0", fixedIn: "2.0", category: "LIBRARY", severity: "HIGH", cvss: null });
  });
  it("does not take the placeholder 0 for a score, and pairs the word with its own score", () => {
    const s = (severity: string, v3: [string | null, number], v4: [string | null, number]) => parseGithub([advisory({ severity, cvss_severities: { cvss_v3: { vector_string: v3[0], score: v3[1] }, cvss_v4: { vector_string: v4[0], score: v4[1] } } })])[0];
    expect(s("critical", [null, 0], ["CVSS:4.0/AV:N", 9.3])).toMatchObject({ severity: "CRITICAL (CVSS 4.0)", cvss: "9.3" });
    expect(s("critical", ["CVSS:3.1/AV:N", 7.5], ["CVSS:4.0/AV:N", 9.3])).toMatchObject({ severity: "CRITICAL (CVSS 4.0)", cvss: "9.3" });
    expect(s("low", ["CVSS:3.1/AV:N", 5.3], [null, 0])).toMatchObject({ severity: "LOW (CVSS 3.1)", cvss: "5.3" });
    expect(s("high", [null, 0], [null, 0])).toMatchObject({ severity: "HIGH", cvss: null });
  });
  it("refuses an advisory whose address is not of the web", () => { expect(parseGithub([advisory({ html_url: "javascript:alert(1)" })])).toEqual([]); });
  it("leaves out demonstration code and the keys printed in it", () => {
    const key = "ab".repeat(32);
    expect(withoutExamples(`Before\n\`\`\`js\nconst k = "${key}"\n\`\`\`\nAfter, key: 0x${key}. Commit ${"c".repeat(40)} and \`name\` stay.`)).toBe(`Before\n[Example code left out: see the source]\nAfter, key: [value left out]. Commit ${"c".repeat(40)} and \`name\` stay.`);
    expect(withoutExamples(`Cut\n~~~\n${key}`)).not.toContain("abab");
    expect(parseGithub([advisory({ description: `\`\`\`\n${key}\n\`\`\`` })])[0].description).not.toContain(key);
  });
  it("accepts the list of one project, whatever it calls its package", () => {
    const [f] = parseGithub([advisory({ vulnerabilities: [{ package: { ecosystem: "", name: "anything" }, vulnerable_version_range: "1<=x<2", patched_versions: "2" }] })], { source: "electrum", category: "WALLET_SOFTWARE", software: "Electrum" });
    expect(f).toMatchObject({ source: "electrum", affectedSoftware: "Electrum", affectedVersions: "1<=x<2", fixedIn: "2" });
  });
});

describe("bitcoincore.org", () => {
  it("reads title, date and extract of each advisory", () => {
    const [a, b] = parseBitcoinCore(HTML);
    expect(a).toMatchObject({ identifier: "CVE-2000-99991", title: "CVE-2000-99991 - A & B", description: "First extract.", evidenceUrl: "https://bitcoincore.org/en/2024/07/03/disclose-a/", publishedAt: new Date("2024-07-03T00:00:00Z"), severity: null });
    expect(b).toMatchObject({ identifier: "bitcoincore.org/en/2024/10/08/disclose-no-id/", description: "Disclosure without identifier" });
  });
  it("complains when the page has no advisory instead of saying that there are none", () => { expect(() => parseBitcoinCore("<html></html>")).toThrow(/layout/); });
  it("never lets HTML through", () => { expect(plainText('<img src=x onerror="a()"> a &lt;b&gt; &#39;c&#39; &#x41; &unknown;')).toBe("a <b> 'c' A &unknown;"); expect(plainText("a &#99999999; b")).toBe("a &#99999999; b"); });
});

describe("one record per finding", () => {
  const official = parseBitcoinCore(HTML)[0];
  const [nvd] = parseNvd(page(cve({ id: "CVE-2000-99991", metrics: { cvssMetricV31: [metric("3.1", 7.5, "HIGH")] } }, "Bitcoin Core has a problem.")));
  it("the project leads and the others complete it, in any order", () => {
    const merged = mergeFindings([nvd, official]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ source: "bitcoin-core", title: official.title, severity: "HIGH (CVSS 3.1, NVD)", cvss: "7.5", description: "First extract.\n\nNVD: Bitcoin Core has a problem.", modifiedAt: nvd.modifiedAt });
    expect(merged[0].references).toEqual([nvd.evidenceUrl, "https://example.org/a"]);
    expect(mergeFindings([official, nvd])).toEqual(merged);
    expect(mergeFindings([official, { ...nvd, affectedVersions: "< 2", fixedIn: "2" }])[0]).toMatchObject({ affectedVersions: "< 2 (NVD)", fixedIn: "2 (NVD)" });
  });
  it("recognises an advisory without CVE when exactly one CVE points at it", () => {
    const [project] = parseGithub([advisory({ html_url: "https://example.org/a" })]);
    expect(mergeFindings([project, nvd]).map((f) => f.identifier)).toEqual(["CVE-2000-99991"]);
    const [other] = parseNvd(page(cve({ id: "CVE-2000-99992" })));
    expect(mergeFindings([project, nvd, other])).toHaveLength(3);
  });
});

describe("breaches", () => {
  it("keeps metadata only", () => {
    const [i] = parseHibp([breach()]);
    expect(i).toEqual({ name: "Sample (Have I Been Pwned, 2019-05-06)", organisation: "Sample", technology: null, description: "In May 2019, the cryptocurrency exchange Sample suffered a data breach. Data & more.", impact: "1,234,567 accounts. Kinds of data exposed: email addresses. Added to the catalogue on 2020-01-02.", remediation: null, category: "DATABASE_LEAK", publishedAt: new Date("2019-05-06T00:00:00Z"), sourceUrl: "https://haveibeenpwned.com/Breach/Sample", references: ["https://example.org/notice"], confidence: "HIGH" });
    expect(JSON.stringify(i)).not.toContain("dump.example");
  });
  it("goes by who was breached, not by the data or a passing mention", () => {
    const ok = (Description: string, over = {}) => judgeBreach(breach({ Description, ...over })) === null;
    expect(ok("In June 2020, the hardware crypto wallet manufacturer X suffered a data breach.")).toBe(true);
    expect(ok("In October 2014, the Bitcoin exchange X was hacked.")).toBe(true);
    expect(ok("In 2021, the shop X suffered a data breach. The data included cryptocurrency wallet addresses.", { DataClasses: ["Cryptocurrency wallet addresses"] })).toBe(false);
    expect(ok("In 2014, a dump of passwords was posted to a Russian Bitcoin forum.")).toBe(false);
    expect(ok("In 2009, the e-wallet service X suffered a data breach.")).toBe(false);
    for (const flag of ["IsFabricated", "IsSpamList", "IsSensitive", "IsRetired", "IsMalware", "IsStealerLog"]) expect(judgeBreach(breach({ [flag]: true }))).not.toBeNull();
    expect(judgeBreach(breach({ IsVerified: false }))).not.toBeNull();
  });
});

describe("reading the sources", () => {
  const clients = (over = {}) => ({ nvd: off("nvd"), github: off("gh"), bitcoinCore: { text: async () => HTML }, ...over });
  it("asks NVD once for each term and follows its pages", async () => {
    const nvd = new FakeClient("nvd", (u) => (u.includes("=electrum") ? { ...page(cve({ id: u.includes("startIndex=1") ? "CVE-2000-99992" : "CVE-2000-99990" })), totalResults: 2 } : page()));
    const r = await readers.nvd(clients({ nvd }));
    expect(r.items.map((f) => f.identifier)).toEqual(["CVE-2000-99990", "CVE-2000-99992"]);
    expect(nvd.calls).toHaveLength(NVD_TERMS.length + 1);
    expect(nvd.calls.every((u) => new URL(u).host === "services.nvd.nist.gov")).toBe(true);
  });
  it("warns when a GitHub answer is full, and does not take an error for an empty list", async () => {
    const github = new FakeClient("gh", () => Array.from({ length: 100 }, () => advisory()));
    expect((await readers["github-advisories"](clients({ github }))).warning).toMatch(/newest 100/);
    expect(github.calls).toHaveLength(PACKAGES.length);
    await expect(readers.electrum(clients({ github: new FakeClient("gh", () => ({ message: "no" })) }))).rejects.toThrow(/format/);
    await expect(readIncidents(new FakeClient("hibp", () => ({})))).rejects.toThrow(/format/);
  });
  it("stops between requests when asked to", async () => { await expect(readers.nvd(clients(), () => true)).rejects.toThrow(/Stopped/); });
  it("keeps within the public limit of NVD, and every source is in the catalogue", () => {
    expect(INTELLIGENCE_PROVIDERS.find((p) => p.key === "nvd")!.minIntervalMs).toBeGreaterThanOrEqual(6000);
    expect(new Set(CATALOGUE.map((c) => c.key)).size).toBe(CATALOGUE.length);
  });
});

describe("storing", () => {
  const ids = new Map([["bitcoin-core", 1], ["electrum", 2], ["github-advisories", 3], ["nvd", 4], ["hibp", 5], ["manual", 6]]);
  const found = (text?: string, over = {}) => mergeFindings(parseNvd(page(cve({ metrics: { cvssMetricV31: [metric("3.1", 7.5, "HIGH")] }, ...over }, text))));
  const row = (i = 0) => mem.vulnerability[i] as Row;
  it("repeats without writing, and never touches the review", async () => {
    expect(await saveFindings(found(), ids, [])).toEqual({ created: 1, updated: 0, unchanged: 0 });
    Object.assign(row(), { status: "CONFIRMED", reviewNote: "checked", confidence: "LOW", category: "OTHER" });
    expect(await saveFindings(found(), ids, [])).toEqual({ created: 0, updated: 0, unchanged: 1 });
    expect(await saveFindings(found("Electrum has new text."), ids, [])).toEqual({ created: 0, updated: 1, unchanged: 0 });
    expect(row()).toMatchObject({ description: "Electrum has new text.", status: "CONFIRMED", reviewNote: "checked", confidence: "LOW", category: "OTHER" });
  });
  it("a CVE assigned later continues the same record", async () => {
    await saveFindings(mergeFindings(parseGithub([advisory()])), ids, []);
    row().status = "CONFIRMED";
    await saveFindings(mergeFindings(parseGithub([advisory({ cve_id: "CVE-2000-99993" })])), ids, []);
    expect(mem.vulnerability).toHaveLength(1);
    expect(row()).toMatchObject({ identifier: "CVE-2000-99993", status: "CONFIRMED" });
  });
  it("joins two stored records and keeps review and links", async () => {
    await saveFindings(mergeFindings(parseGithub([advisory()])), ids, []);
    await saveFindings(found(undefined, { id: "CVE-2000-99993" }), ids, []);
    Object.assign(row(), { status: "CONFIRMED", reviewNote: "mine" });
    mem.links.push({ id: 1, vulnerabilityId: row().id });
    await saveFindings(mergeFindings(parseGithub([advisory({ cve_id: "CVE-2000-99993" })])), ids, []);
    expect(mem.vulnerability).toHaveLength(1);
    expect(row()).toMatchObject({ identifier: "CVE-2000-99993", status: "CONFIRMED", reviewNote: "mine" });
    expect(mem.links[0].vulnerabilityId).toBe(row().id);
  });
  it("joining two reviewed records loses no note and leaves a trace", async () => {
    await saveFindings(mergeFindings(parseGithub([advisory()])), ids, []);
    await saveFindings(found(undefined, { id: "CVE-2000-99993" }), ids, []);
    Object.assign(row(0), { status: "CONFIRMED", reviewNote: "first" }); Object.assign(row(1), { status: "IN_REVIEW", reviewNote: "second" });
    await saveFindings(mergeFindings(parseGithub([advisory({ cve_id: "CVE-2000-99993" })])), ids, []);
    expect(row()).toMatchObject({ status: "IN_REVIEW", reviewNote: "second\n\nGHSA-xxxx-xxxx-0001: first" });
    expect(mem.audit).toMatchObject([{ userId: null, action: "vulnerability.merge", detail: { kept: "CVE-2000-99993", removed: "GHSA-xxxx-xxxx-0001", status: "CONFIRMED", reviewNote: "first" } }]);
  });
  it("an advisory known by its CVE is not stored again while the source of the CVE is down", async () => {
    const project = parseGithub([advisory({ html_url: "https://example.org/a" })]);
    await saveFindings(mergeFindings([...project, ...parseNvd(page(cve()))]), ids, []);
    row().status = "NOT_RELEVANT";
    expect(await saveFindings(mergeFindings(project), ids, ["nvd"])).toMatchObject({ created: 0 });
    expect(mem.vulnerability).toHaveLength(1);
    expect(row()).toMatchObject({ identifier: "CVE-2000-99990", status: "NOT_RELEVANT" });
  });
  it("a record written by hand stays as it is", async () => {
    mem.vulnerability.push({ id: 1, identifier: "CVE-2000-99990", sourceId: 6, title: "Mine", references: [] });
    expect(await saveFindings(found(), ids, [])).toMatchObject({ unchanged: 1 });
    expect(row().title).toBe("Mine");
  });
  it("a source that is down does not impoverish the record", async () => {
    const official = parseBitcoinCore(HTML)[0];
    const both = mergeFindings([official, ...parseNvd(page(cve({ id: "CVE-2000-99991", metrics: { cvssMetricV31: [metric("3.1", 7.5, "HIGH")] } }, "Bitcoin Core has a problem.")))]);
    await saveFindings(both, ids, []);
    expect(await saveFindings(mergeFindings([official]), ids, ["nvd"])).toEqual({ created: 0, updated: 0, unchanged: 1 });
    expect(await saveFindings(mergeFindings(parseNvd(page(cve({ id: "CVE-2000-99991", metrics: { cvssMetricV31: [metric("3.1", 7.5, "HIGH")] } }, "Bitcoin Core has a problem.")))), ids, ["bitcoin-core"])).toEqual({ created: 0, updated: 0, unchanged: 1 });
    expect(row()).toMatchObject({ title: official.title, sourceId: 1, severity: "HIGH (CVSS 3.1, NVD)" });
    expect(keepKnown({ ...row(), cvss: "7.5" } as never, { ...row(), cvss: "8.0", severity: "HIGH (CVSS 3.1)" } as never, false).cvss).toBe("8.0");
  });
  it("incidents follow the address of their entry", async () => {
    await saveIncidents(parseHibp([breach()]), 5);
    Object.assign(mem.incident[0], { status: "CONFIRMED", reviewNote: "seen" });
    expect(await saveIncidents(parseHibp([breach()]), 5)).toEqual({ created: 0, updated: 0, unchanged: 1 });
    expect(await saveIncidents(parseHibp([breach({ Title: "Renamed" })]), 5)).toMatchObject({ updated: 1 });
    expect(mem.incident).toHaveLength(1);
    expect(mem.incident[0]).toMatchObject({ organisation: "Renamed", status: "CONFIRMED", reviewNote: "seen" });
  });
  it("compares dates, lists and decimals by value", () => { expect(changes({ a: new Date(5), b: ["x"], c: null, d: 1 }, { a: new Date(5), b: ["x"], c: null, d: 2 })).toEqual({ d: 2 }); });
});

describe("writing by hand", () => {
  // The first words of the public list in alphabetical order: the shape of a phrase, and nobody's.
  const PHRASE = wordlist.slice(0, 12).join(" ");
  const finding = { identifier: "", title: "T", description: "D", affectedSoftware: "S", category: "OTHER", publishedAt: "2020-01-02", evidenceUrl: "https://example.org/x", confidence: "LOW", severity: "", cvss: "7.5" };
  it("refuses keys and recovery phrases", () => {
    expect(looksSecret(`The paper says: ${PHRASE}, and goes on`)).toBe(true);
    expect(looksSecret(wordlist.slice(0, 11).join(" "))).toBe(false);
    expect(looksSecret(`5${"K".repeat(50)}`)).toBe(true);
    for (const s of [`T${"K".repeat(51)}`, `6P${"K".repeat(56)}`, `Private key: 0x${"ab".repeat(32)}`]) expect(looksSecret(s), s).toBe(true);
    expect(looksSecret("The advisory says that a wallet could show a recovery phrase on its screen, transaction " + "ab".repeat(32))).toBe(false);
    expect(reviewSchema.safeParse({ status: "CONFIRMED", confidence: "LOW", reviewNote: PHRASE }).success).toBe(false);
    expect(vulnerabilitySchema.safeParse({ ...finding, description: PHRASE }).success).toBe(false);
  });
  it("needs a public https source and a real date", () => {
    expect(vulnerabilitySchema.parse(finding)).toMatchObject({ identifier: null, severity: null, cvss: "7.5", fixedIn: null, publishedAt: new Date("2020-01-02T00:00:00Z") });
    for (const bad of ["http://example.org", "javascript:alert(1)", "https://user:pass@example.org", "https://localhost/x", "https://10.0.0.1/x", "https://host.local/x", "https://leak.onion/x", "", "nothing"]) expect(evidenceUrl.safeParse(bad).success, bad).toBe(false);
    for (const bad of ["2020-13-40", "2999-01-01", "yesterday"]) expect(vulnerabilitySchema.safeParse({ ...finding, publishedAt: bad }).success, bad).toBe(false);
    expect(vulnerabilitySchema.safeParse({ ...finding, cvss: "11" }).success).toBe(false);
    expect(incidentSchema.safeParse({ name: "N", organisation: "O", description: "D", category: "CUSTODY", publishedAt: "2020-01-02", confidence: "LOW" }).success).toBe(false);
  });
  it("does not let anyone rewrite what a source published", async () => {
    mem.vulnerability.push({ id: 1, identifier: "CVE-2000-99990", sourceId: 4 });
    await expect(editVulnerability("1", vulnerabilitySchema.parse(finding))).rejects.toMatchObject({ code: "PUBLISHED" });
    await expect(editVulnerability("2", vulnerabilitySchema.parse(finding))).rejects.toMatchObject({ status: 404 });
  });
});

describe("evidence of a wallet", () => {
  const link = { walletId: "7", record: "CVE-2000-99990", evidenceUrl: "https://example.org/report", note: "Page 3 of the report names this address as created with the affected version.", aboutThisWallet: true };
  it("needs an address, a statement and a confirmation", () => {
    expect(assessmentSchema.safeParse(link).success).toBe(true);
    for (const bad of [{ evidenceUrl: "http://example.org" }, { note: "it is old" }, { aboutThisWallet: false }, { record: "" }, { aboutThisWallet: undefined }]) expect(assessmentSchema.safeParse({ ...link, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
  it("links only to what is in the library, once", async () => {
    const a = assessmentSchema.parse(link);
    await expect(linkEvidence(a, "ana")).rejects.toMatchObject({ status: 404 });
    mem.vulnerability.push({ id: 1, identifier: "CVE-2000-99990", sourceId: 4, status: "NOT_RELEVANT" });
    await expect(linkEvidence(a, "ana")).rejects.toMatchObject({ code: "NOT_RELEVANT" });
    mem.vulnerability[0].status = "UNREVIEWED";
    expect(await linkEvidence(a, "ana")).toMatchObject({ walletId: 7n, vulnerabilityId: 1, incidentId: null, createdBy: "ana" });
    await expect(linkEvidence(a, "ana")).rejects.toMatchObject({ code: "EXISTS" });
    await expect(linkEvidence({ ...a, walletId: "8" }, "ana")).rejects.toMatchObject({ status: 404 });
  });
  it("counts, and does not grade", () => { expect([0, 1, 3].map(evidenceStatus)).toEqual(["No evidence recorded", "1 linked record", "3 linked records"]); });
});

describe("filters and reports", () => {
  it("ignores unusable filters and hides what was discarded", () => {
    expect(vulnerabilityQuery.parse({ status: "x", severity: "x", from: "abc", page: "-4", q: "a" })).toEqual({ q: "a", page: 1 });
    expect(vulnerabilityWhere(vulnerabilityQuery.parse({ severity: "HIGH", to: "2020" }))).toMatchObject({ status: { not: "NOT_RELEVANT" }, severity: { startsWith: "HIGH" }, publishedAt: { lt: new Date("2021-01-01T00:00:00Z") } });
    expect(vulnerabilityWhere(vulnerabilityQuery.parse({ status: "ALL" })).status).toBeUndefined();
    expect(period({ from: "2020-01-01", to: "x" })).toEqual({ from: new Date("2020-01-01T00:00:00Z"), to: undefined });
  });
  it("every finding falls in one row of the table of severities", () => { expect(["HIGH (CVSS 3.1)", "NONE (CVSS 3.1)", "(NVD)", null].map(severityKey)).toEqual(["HIGH", "OTHER", "", ""]); });
  it("writes published text as text", () => {
    const md = toMarkdown({ title: "T", subject: "S", generatedAt: "2026-01-02T03:04:05.000Z", sources: [{ name: "N", url: "https://example.org", note: "note" }], limits: ["L"], sections: [{ title: "A", table: { head: ["H"], rows: [["a | b\n<script>x</script> [c](javascript:d)"], [{ text: "t", url: "https://example.org/a|b" }], [{ text: "j", url: "javascript:e" }]] } }, { title: "B", table: { head: ["H"], rows: [] } }] });
    expect(md).toContain("| a \\| b \\<script\\>x\\</script\\> \\[c\\](javascript:d) |");
    expect(md).toContain("| t <https://example.org/a%7Cb> |");
    expect(md).toContain("| j |");
    expect(md).toContain("None in this period.");
  });
});
