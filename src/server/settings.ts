import { z } from "zod";
import { db } from "./db";
import { WORKER_NAMES, WORKERS, type WorkerName } from "./queues";

export const ALERT_TYPES = ["REACTIVATED", "OUTGOING", "INCOMING", "BALANCE_CHANGE", "TOKEN_MOVEMENT"] as const;
/** One optional value per worker. Missing means the normal one. Names of workers that no longer exist are dropped. */
const perWorker = <T extends z.ZodType<number>>(value: (name: WorkerName) => T) =>
  z.object(Object.fromEntries(WORKER_NAMES.map((n) => [n, value(n).optional()])) as Record<WorkerName, z.ZodOptional<T>>).default({} as never);
/** 0 keeps everything. A month at least otherwise: the dashboard and the alert rules read recent records. */
const days = z.number().int().max(3650).refine((d) => d === 0 || d >= 30, "0 (keep everything) or at least 30 days").default(0);

export const settingsSchema = z.object({
  minBalanceEur: z.number().min(0).max(1e9).default(100),
  minInactiveYears: z.number().min(0).max(20).default(1),
  thresholds: z.object({ dormant: z.number().positive(), long: z.number().positive(), deep: z.number().positive(), ancient: z.number().positive() })
    .refine((t) => t.dormant < t.long && t.long < t.deep && t.deep < t.ancient, "Thresholds must increase")
    .default({ dormant: 1, long: 3, deep: 5, ancient: 10 }),
  currency: z.enum(["EUR", "USD"]).default("EUR"),
  /** Start a new, finer historical pass when the previous one ends. */
  autopilot: z.boolean().default(true),
  /** Read every new block to notice movements of known wallets. */
  followChain: z.boolean().default(true),
  /** Also register unknown addresses found in new blocks. Off by default: they are active by definition. */
  registerFromLive: z.boolean().default(false),
  /** Also raise alerts for wallets that were not dormant. */
  alertActive: z.boolean().default(false),
  maxWallets: z.number().int().min(1000).max(100_000_000).default(3_000_000),
  recheckDays: z.number().int().min(1).max(365).default(14),
  alertTypes: z.array(z.enum(ALERT_TYPES)).default([...ALERT_TYPES]),
  /** Balance and token alerts need a change of at least one of the two. Both 0: any change. */
  alertMinPercent: z.number().min(0).max(1000).default(0),
  alertMinEur: z.number().min(0).max(1e9).default(0),
  /** Seconds between runs of each worker. */
  every: perWorker((n) => z.number().int().min(WORKERS[n].minMs / 1000).max(WORKERS[n].maxMs / 1000)),
  /** Runs of one worker at the same time, all networks together. */
  concurrency: perWorker(() => z.number().int().min(1).max(20)),
  retention: z.object({ alerts: days, scores: days, usage: days, audit: days }).default({ alerts: 0, scores: 0, usage: 0, audit: 0 }),
});
export type Settings = z.infer<typeof settingsSchema>;

export async function getSettings(): Promise<Settings> {
  const row = await db.setting.findUnique({ where: { key: "app" } });
  return settingsSchema.parse(row?.value ?? {});
}
export async function saveSettings(s: Settings) {
  const value = settingsSchema.parse(s);
  await db.setting.upsert({ where: { key: "app" }, create: { key: "app", value }, update: { value } });
  return value;
}
