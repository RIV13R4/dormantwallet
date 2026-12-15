import type { Confidence, WalletClass } from "@prisma/client";

/**
 * Dormancy Score, method 1. See docs/scoring.md.
 * It measures how long and how completely an address has been still. It says nothing about
 * ownership, abandonment or security.
 */
export const METHOD_VERSION = 1;
export const YEAR_MS = 365.25 * 86_400_000;

export type Thresholds = { dormant: number; long: number; deep: number; ancient: number };
export const DEFAULT_THRESHOLDS: Thresholds = { dormant: 1, long: 3, deep: 5, ancient: 10 };

export type DormancyInput = {
  firstActivityAt: Date | null;
  lastActivityAt: Date | null;
  lastIncomingAt: Date | null;
  lastOutgoingAt: Date | null;
  /** true proven never sent, false has sent, null unknown */
  neverSpent: boolean | null;
  txCount: number | null;
  /** Earliest sighting in our scans: a safe lower bound when the first activity is unknown. */
  seenFirstAt: Date;
};
export type Component = { key: "inactivity" | "spending" | "density" | "recent"; weight: number; value: number | null };
export type DormancyResult = { classification: WalletClass; spendClass: WalletClass; score: number | null; components: Component[] };

const years = (from: Date, now: Date) => Math.max(0, (now.getTime() - from.getTime()) / YEAR_MS);
const clamp = (n: number) => Math.min(1, Math.max(0, n));

export function classify(lastActivityAt: Date | null, now: Date, t: Thresholds = DEFAULT_THRESHOLDS): WalletClass {
  if (!lastActivityAt) return "UNASSESSED";
  const y = years(lastActivityAt, now);
  if (y >= t.ancient) return "ANCIENT";
  if (y >= t.deep) return "DEEP_DORMANT";
  if (y >= t.long) return "LONG_DORMANT";
  if (y >= t.dormant) return "DORMANT";
  return "ACTIVE";
}

export function assess(w: DormancyInput, now: Date, t: Thresholds = DEFAULT_THRESHOLDS): DormancyResult {
  const classification = classify(w.lastActivityAt, now, t);
  if (!w.lastActivityAt) return { classification, spendClass: "UNASSESSED", score: null, components: [] };

  // "Never spent" counts from the first receipt. An unknown last spend stays unknown.
  const spendSince = w.neverSpent === true ? w.firstActivityAt ?? w.seenFirstAt : w.lastOutgoingAt;
  const spendClass = classify(spendSince, now, t);
  const life = w.firstActivityAt ? Math.max(1, years(w.firstActivityAt, now)) : null;
  const components: Component[] = [
    // Spending weighs most: it is the only movement the owner controls. Strangers send dust to old addresses.
    { key: "inactivity", weight: 30, value: clamp(years(w.lastActivityAt, now) / 10) },
    { key: "spending", weight: 50, value: spendSince ? clamp(years(spendSince, now) / 10) : null },
    { key: "density", weight: 10, value: life && w.txCount !== null ? 1 / (1 + w.txCount / life) : null },
    { key: "recent", weight: 10, value: w.lastIncomingAt ? clamp(years(w.lastIncomingAt, now) / 2) : null },
  ];
  const known = components.filter((c) => c.value !== null);
  const total = known.reduce((s, c) => s + c.weight, 0);
  const score = Math.round((100 * known.reduce((s, c) => s + c.weight * c.value!, 0)) / total);
  return { classification, spendClass, score, components };
}

export type Evidence = { lastActivityAt: Date | null; complete: boolean; reconciled: boolean; neverSpent: boolean | null; lastOutgoingAt: Date | null };
export function rateConfidence(e: Evidence): Confidence {
  if (!e.lastActivityAt) return "NONE";
  if (e.neverSpent !== true && !e.lastOutgoingAt) return "LOW";
  return e.complete && e.reconciled ? "HIGH" : "MEDIUM";
}
