import type { Prisma } from "@prisma/client";
import { db } from "../db";
import type { Finding, Incident } from "./parse";
import { CATALOGUE, INTELLIGENCE_PROVIDERS } from "./sources";

/** Sources and their providers exist before they are used. What was set in Settings is never touched. */
export async function ensureSources(): Promise<Map<string, number>> {
  for (const p of INTELLIGENCE_PROVIDERS) await db.provider.upsert({ where: { key: p.key }, create: p, update: {} });
  const ids = new Map<string, number>();
  for (const { key, ...text } of CATALOGUE) ids.set(key, (await db.intelligenceSource.upsert({ where: { key }, create: { key, ...text }, update: text })).id);
  return ids;
}
export const noteSync = (key: string, error: string | null, done: boolean) =>
  db.intelligenceSource.update({ where: { key }, data: { lastError: error?.slice(0, 500) ?? null, ...(done && { lastSyncAt: new Date() }) } });

/** What synchronising may write. Status, notes, confidence and category belong to the reviewer once the record exists. */
export type Published = Pick<Finding, "title" | "description" | "affectedSoftware" | "affectedVersions" | "fixedIn" | "severity" | "cvss" | "publishedAt" | "modifiedAt" | "evidenceUrl" | "references"> & { sourceId: number };
const text = (v: unknown) => (v instanceof Date ? v.toISOString() : Array.isArray(v) ? JSON.stringify(v) : v === null || v === undefined ? null : String(v));
/** Only the fields whose value is different, so that a run without news writes nothing. */
export function changes<T extends object>(before: object, after: T): Partial<T> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => text((before as Record<string, unknown>)[k]) !== text(v))) as Partial<T>;
}

/** When a source could not be read, what it contributed before is kept instead of being replaced by a poorer record. */
export function keepKnown(before: Published, after: Published, sourceDown: boolean): Published {
  const known = { ...after, affectedVersions: after.affectedVersions ?? before.affectedVersions, fixedIn: after.fixedIn ?? before.fixedIn, modifiedAt: after.modifiedAt ?? before.modifiedAt,
    ...(after.cvss === null && before.cvss !== null && { cvss: before.cvss, severity: before.severity }), description: before.description.startsWith(after.description) ? before.description : after.description, references: [...new Set([...before.references, ...after.references])].filter((u) => u !== before.evidenceUrl).slice(0, 40) };
  if (!sourceDown) return known;
  // The main source is the one missing: its record stays, and only new links are added.
  return { ...before, references: known.references };
}

/** `down`: sources that did not answer in this run. */
export async function saveFindings(found: Finding[], ids: Map<string, number>, down: string[]) {
  const n = { created: 0, updated: 0, unchanged: 0 };
  const downIds = new Set(down.map((k) => ids.get(k)));
  for (const { identifier, aliases, source, category, confidence, ...rest } of found) {
    const data: Published = { ...rest, sourceId: ids.get(source)! };
    const rows = await db.vulnerability.findMany({ where: { identifier: { in: [identifier, ...aliases] } }, include: { source: { select: { key: true } } } });
    // Without its CVE, because the source that gives it is down, the finding is still the one with the same advisory: no second record.
    if (!rows.length && !identifier.startsWith("CVE-")) rows.push(...await db.vulnerability.findMany({ where: { evidenceUrl: { in: [rest.evidenceUrl] }, source: { key: { not: "manual" } } }, include: { source: { select: { key: true } } } }));
    const main = rows.find((r) => r.identifier === identifier) ?? rows.find((r) => r.source.key !== "manual");
    if (!main) { await db.vulnerability.create({ data: { ...data, identifier, category, confidence } }); n.created++; continue; }
    // Stored twice because its CVE was not known yet: the links of wallets and the review move to the main record, and the audit log says so.
    for (const twin of rows.filter((r) => r.id !== main.id && r.source.key !== "manual")) await db.$transaction([
      db.walletRiskAssessment.updateMany({ where: { vulnerabilityId: twin.id }, data: { vulnerabilityId: main.id } }),
      ...(twin.status !== "UNREVIEWED" || twin.reviewNote ? [db.vulnerability.update({ where: { id: main.id }, data: { ...(main.status === "UNREVIEWED" && { status: twin.status, confidence: twin.confidence }), reviewNote: [main.reviewNote, main.reviewNote && twin.reviewNote ? `${twin.identifier}: ${twin.reviewNote}` : twin.reviewNote].filter(Boolean).join("\n\n") || null } })] : []),
      db.auditLog.create({ data: { userId: null, action: "vulnerability.merge", detail: { kept: main.identifier, removed: twin.identifier, status: twin.status, confidence: twin.confidence, reviewNote: twin.reviewNote } } }),
      db.vulnerability.delete({ where: { id: twin.id } }),
    ]);
    if (main.source.key === "manual") { n.unchanged++; continue; } // Written by a person: stays as it is.
    const before: Published = { ...main, cvss: main.cvss?.toString() ?? null };
    const update: Prisma.VulnerabilityUncheckedUpdateInput = changes({ ...before, identifier: main.identifier }, { ...(down.length ? keepKnown(before, data, downIds.has(main.sourceId)) : data), identifier: main.identifier.startsWith("CVE-") && !identifier.startsWith("CVE-") ? main.identifier : identifier });
    if (!Object.keys(update).length) { n.unchanged++; continue; }
    await db.vulnerability.update({ where: { id: main.id }, data: update });
    n.updated++;
  }
  return n;
}

export async function saveIncidents(found: Incident[], sourceId: number) {
  const n = { created: 0, updated: 0, unchanged: 0 };
  for (const { category, confidence, ...data } of found) {
    // The address of the entry does not change; its title and date can be corrected by the catalogue.
    const before = await db.securityIncident.findFirst({ where: { sourceId, sourceUrl: data.sourceUrl } });
    if (!before) {
      const taken = await db.securityIncident.findUnique({ where: { name: data.name }, select: { id: true } });
      if (taken) { n.unchanged++; continue; } // The same incident, entered by hand.
      await db.securityIncident.create({ data: { ...data, category, confidence, sourceId } });
      n.created++;
      continue;
    }
    const update = changes(before, data);
    if (!Object.keys(update).length) { n.unchanged++; continue; }
    await db.securityIncident.update({ where: { id: before.id }, data: update });
    n.updated++;
  }
  return n;
}
