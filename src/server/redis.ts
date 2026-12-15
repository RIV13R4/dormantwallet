import IORedis from "ioredis";
import { env } from "./env";

const g = globalThis as unknown as { dwRedis?: IORedis };
/** Shared connection. maxRetriesPerRequest must be null for BullMQ workers. */
export const redis = () => (g.dwRedis ??= new IORedis(env().REDIS_URL, { maxRetriesPerRequest: null }));

export async function cachedJson<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
  const hit = await redis().get(`dw:cache:${key}`);
  if (hit) return JSON.parse(hit) as T;
  const value = await load();
  await redis().set(`dw:cache:${key}`, JSON.stringify(value), "EX", seconds);
  return value;
}
