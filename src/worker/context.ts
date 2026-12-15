import { randomUUID } from "node:crypto";
import { redis } from "../server/redis";

/** Set on shutdown. Long loops check it between units of work, so nothing is cut halfway. */
export const stop = { requested: false };
const BUDGET_MS = 45_000;

/** True while the step should keep going in this run. */
export const budget = () => {
  const end = Date.now() + BUDGET_MS;
  return () => !stop.requested && Date.now() < end;
};

const LOCK_MS = 300_000;
/** Runs `fn` unless another run of the same step is in progress. */
export async function exclusive<T>(name: string, fn: () => Promise<T>): Promise<T | "busy"> {
  const key = `dw:lock:${name}`;
  const token = randomUUID();
  if (!(await redis().set(key, token, "PX", LOCK_MS, "NX"))) return "busy";
  const renew = setInterval(() => void redis().pexpire(key, LOCK_MS), LOCK_MS / 3);
  try { return await fn(); } finally {
    clearInterval(renew);
    if ((await redis().get(key)) === token) await redis().del(key);
  }
}
