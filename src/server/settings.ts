import { z } from "zod";
import { db } from "./db";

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
