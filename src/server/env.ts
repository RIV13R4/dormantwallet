import { z } from "zod";

const blank = (v: unknown) => (v === "" ? undefined : v);
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  APP_ORIGIN: z.string().url(),
  WORKERS: z.string().optional().default(""),
  ETH_RPC_URL: z.preprocess(blank, z.string().url().optional()),
  ETH_RPC_IS_ARCHIVE: z.preprocess((v) => v === "1" || v === "true", z.boolean()),
  COINGECKO_API_KEY: z.preprocess(blank, z.string().optional()),
});
let cached: z.infer<typeof schema> | undefined;
export const env = () => (cached ??= schema.parse(process.env));
