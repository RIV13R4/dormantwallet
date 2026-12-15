/** Reading, reviewing and writing by hand the records of the library, and linking them to wallets. */
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { z } from "zod";
import { ApiError } from "../api";
import { db } from "../db";
import { INCIDENT_CATEGORIES, STATUSES, VULN_CATEGORIES } from "./sources";
import { ensureSources } from "./store";

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

/* ---- Reading ---- */

const option = <T extends string>(values: readonly [T, ...T[]]) => z.enum(values).optional().catch(undefined);
const year = z.coerce.number().int().min(1990).max(2100).optional().catch(undefined);
const common = { q: z.string().trim().max(120).optional().catch(undefined), source: z.string().max(40).optional().catch(undefined), status: option(["ALL", ...keys(STATUSES)]), from: year, to: year, page: z.coerce.number().int().min(1).max(1000).catch(1) };
/** Anything that cannot be used is ignored: these values come from the address bar. */
export const vulnerabilityQuery = z.object({ ...common, severity: option(SEVERITIES), category: option(keys(VULN_CATEGORIES)) });
export const incidentQuery = z.object({ ...common, category: option(keys(INCIDENT_CATEGORIES)) });
export const PAGE_SIZE = 50;

function shared(f: { source?: string; status?: string; category?: string; from?: number; to?: number }) {
  return {
    // What a reviewer discarded is out of the way unless it is asked for.
    status: f.status === "ALL" ? undefined : f.status ?? { not: "NOT_RELEVANT" }, category: f.category, ...(f.source && { source: { key: f.source } }),
    ...((f.from || f.to) && { publishedAt: { ...(f.from && { gte: new Date(Date.UTC(f.from, 0, 1)) }), ...(f.to && { lt: new Date(Date.UTC(f.to + 1, 0, 1)) }) } }),
  };
}
const like = (q: string) => ({ contains: q, mode: "insensitive" as const });
export const vulnerabilityWhere = (f: z.infer<typeof vulnerabilityQuery>): Prisma.VulnerabilityWhereInput => ({ ...shared(f), ...(f.severity && { severity: { startsWith: f.severity } }),
  ...(f.q && { OR: [{ identifier: like(f.q) }, { title: like(f.q) }, { description: like(f.q) }, { affectedSoftware: like(f.q) }] }) });
export const incidentWhere = (f: z.infer<typeof incidentQuery>): Prisma.SecurityIncidentWhereInput => ({ ...shared(f), ...(f.q && { OR: [{ name: like(f.q) }, { organisation: like(f.q) }, { technology: like(f.q) }, { description: like(f.q) }] }) });

export async function listVulnerabilities(f: z.infer<typeof vulnerabilityQuery>) {
  const where = vulnerabilityWhere(f);
  const [total, items] = await Promise.all([db.vulnerability.count({ where }), db.vulnerability.findMany({ where, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], skip: (f.page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { source: { select: { key: true, name: true } } } })]);
  return { total, page: f.page, size: PAGE_SIZE, items };
}
export async function listIncidents(f: z.infer<typeof incidentQuery>) {
  const where = incidentWhere(f);
  const [total, items] = await Promise.all([db.securityIncident.count({ where }), db.securityIncident.findMany({ where, orderBy: [{ publishedAt: "desc" }, { id: "desc" }], skip: (f.page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { source: { select: { key: true, name: true } } } })]);
  return { total, page: f.page, size: PAGE_SIZE, items };
}
const links = { select: { id: true, walletId: true, createdAt: true, wallet: { select: { address: true, network: { select: { name: true } } } } }, orderBy: { id: "desc" }, take: 100 } as const;
export const recordId = (id: string) => (/^\d{1,9}$/.test(id) ? Number(id) : -1);
export const getVulnerability = (id: string) => db.vulnerability.findUnique({ where: { id: recordId(id) }, include: { source: true, assessments: links } });
export const getIncident = (id: string) => db.securityIncident.findUnique({ where: { id: recordId(id) }, include: { source: true, assessments: links } });

/** Every source with its last reading, for the pages and the report. */
export const sourceStates = () => db.intelligenceSource.findMany({ orderBy: { id: "asc" }, include: { _count: { select: { vulnerabilities: true, incidents: true } } } });

/* ---- Writing ---- */

const PHRASE_WORDS = new Set(wordlist);
/** Private keys in their usual formats, or 12 words in a row of the list used for recovery phrases. Only the shape is looked at, nothing is tested: it is to refuse to store them. */
export function looksSecret(text: string): boolean {
  if (/\b[569][1-9A-HJ-NP-Za-km-z]{50}\b|\b[KLTQc][1-9A-HJ-NP-Za-km-z]{51}\b|\b6P[1-9A-HJ-NP-Za-km-z]{56}\b|\b[xyzt]prv[1-9A-HJ-NP-Za-km-z]{50,}\b|-----BEGIN [A-Z ]*PRIVATE KEY/.test(text) || /\b(?:private|secret) key\W{1,5}(?:0x)?[0-9a-f]{64}\b/i.test(text)) return true;
  let run = 0;
  return text.toLowerCase().split(/[^a-z]+/).filter(Boolean).some((w) => (run = PHRASE_WORDS.has(w) ? run + 1 : 0) >= 12);
}
const safe = (max: number, min = 1) => z.string().trim().min(min).max(max).refine((s) => !looksSecret(s), "this looks like a private key or a recovery phrase. It must never be stored here");
const blank = <T extends z.ZodType>(t: T) => z.preprocess((v) => (typeof v === "string" && !v.trim() ? null : v), t.nullable().default(null));
/** Public and encrypted, and without a user or password inside the address. */
export const evidenceUrl = z.string().trim().max(600).refine((s) => {
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/i.test(u.hostname) && !/\.(local|internal|lan|onion)$/i.test(u.hostname); } catch { return false; }
}, "must be a public https address").refine((s) => !looksSecret(s), "this looks like a secret");
const date = z.string().regex(/^\d{4}-\d\d-\d\d$/, "use a date").transform((s) => new Date(`${s}T00:00:00Z`)).refine((d) => !isNaN(d.getTime()) && d.getTime() < Date.now() + 86_400_000, "must be a real date that is not in the future");

const confidence = z.enum(["LOW", "MEDIUM", "HIGH"]);
export const reviewSchema = z.object({ status: z.enum(keys(STATUSES)), confidence, reviewNote: blank(safe(4000)) });
export const vulnerabilitySchema = z.object({
  identifier: blank(safe(60).refine((s) => /^[\w.:-]+$/.test(s), "only letters, numbers, dots and hyphens")), title: safe(300), description: safe(10_000), affectedSoftware: safe(300), affectedVersions: blank(safe(500)), fixedIn: blank(safe(300)),
  severity: blank(z.enum(SEVERITIES)), cvss: blank(z.string().regex(/^(10(\.0)?|\d(\.\d)?)$/, "from 0.0 to 10.0")), category: z.enum(keys(VULN_CATEGORIES)), publishedAt: date, evidenceUrl, confidence,
});
export const incidentSchema = z.object({
  name: safe(200), organisation: safe(200), technology: blank(safe(200)), description: safe(10_000), impact: blank(safe(2000)), remediation: blank(safe(2000)),
  category: z.enum(keys(INCIDENT_CATEGORIES)), publishedAt: date, sourceUrl: evidenceUrl, confidence,
});

/** The database is the judge of what already exists. */
async function unique<T>(what: string, write: () => Promise<T>): Promise<T> {
  try { return await write(); } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ApiError(409, "EXISTS", `There is already a record with that ${what}.`);
    throw e;
  }
}
const manual = async () => (await ensureSources()).get("manual")!;

export const addVulnerability = async ({ identifier, ...v }: z.infer<typeof vulnerabilitySchema>) => {
  const sourceId = await manual();
  return unique("identifier", () => db.vulnerability.create({ data: { ...v, identifier: identifier ?? `MANUAL-${randomBytes(4).toString("hex").toUpperCase()}`, sourceId } }));
};
export const addIncident = async (v: z.infer<typeof incidentSchema>) => { const sourceId = await manual(); return unique("name", () => db.securityIncident.create({ data: { ...v, sourceId } })); };

const missing = () => new ApiError(404, "NOT_FOUND", "Not found.");
const locked = () => new ApiError(409, "PUBLISHED", "This record is kept as its source publishes it. Use the review fields for your own notes.");
export async function editVulnerability(id: string, { identifier, ...v }: z.infer<typeof vulnerabilitySchema>) {
  const before = await getVulnerability(id);
  if (!before) throw missing();
  if (before.source.key !== "manual") throw locked();
  await unique("identifier", () => db.vulnerability.update({ where: { id: before.id }, data: { ...v, ...(identifier && { identifier }) } }));
}
export async function editIncident(id: string, v: z.infer<typeof incidentSchema>) {
  const before = await getIncident(id);
  if (!before) throw missing();
  if (before.source && before.source.key !== "manual") throw locked();
  await unique("name", () => db.securityIncident.update({ where: { id: before.id }, data: v }));
}

/* ---- Linking a record to a wallet: always a person, always with evidence ---- */

export const assessmentSchema = z.object({
  walletId: z.string().regex(/^\d{1,18}$/),
  /** Identifier of a finding or exact name of an incident, as listed in the library. */
  record: z.string().trim().min(1).max(300),
  evidenceUrl, note: safe(4000, 40),
  /** The person states that the evidence is about this wallet. */
  aboutThisWallet: z.literal(true, "confirm that the evidence is about this wallet"),
});
export async function linkEvidence(a: z.infer<typeof assessmentSchema>, user: string) {
  const wallet = await db.wallet.findUnique({ where: { id: BigInt(a.walletId) }, select: { id: true } });
  if (!wallet) throw new ApiError(404, "NOT_FOUND", "Wallet not found.");
  const vulnerability = await db.vulnerability.findUnique({ where: { identifier: a.record }, select: { id: true, status: true } });
  const incident = vulnerability ? null : await db.securityIncident.findUnique({ where: { name: a.record }, select: { id: true, status: true } });
  const record = vulnerability ?? incident;
  if (!record) throw new ApiError(404, "NOT_FOUND", "No finding or incident in the library has that identifier or name.");
  if (record.status === "NOT_RELEVANT") throw new ApiError(409, "NOT_RELEVANT", "That record was reviewed as not relevant, so it cannot be linked.");
  const target = { walletId: wallet.id, vulnerabilityId: vulnerability?.id ?? null, incidentId: incident?.id ?? null };
  if (await db.walletRiskAssessment.findFirst({ where: target, select: { id: true } })) throw new ApiError(409, "EXISTS", "This wallet is already linked to that record.");
  return db.walletRiskAssessment.create({ data: { ...target, evidenceUrl: a.evidenceUrl, note: a.note, createdBy: user } });
}

/** Identifiers to choose from, in alphabetical order: nothing about the wallet takes part. */
export async function linkable(): Promise<string[]> {
  const where = { status: { not: "NOT_RELEVANT" } };
  const [v, i] = await Promise.all([db.vulnerability.findMany({ where, select: { identifier: true } }), db.securityIncident.findMany({ where, select: { name: true } })]);
  return [...v.map((x) => x.identifier), ...i.map((x) => x.name)].sort();
}
export const evidenceStatus = (n: number) => (n === 0 ? "No evidence recorded" : `${n} linked ${n === 1 ? "record" : "records"}`);
