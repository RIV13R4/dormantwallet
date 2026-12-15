import { randomUUID } from "node:crypto";
import { availableParallelism, freemem, loadavg, totalmem } from "node:os";
import { getHeapStatistics } from "node:v8";
import { redis } from "../server/redis";

/** Set on shutdown. Long loops check it between units of work, so nothing is cut halfway. */
export const stop = { requested: false };
const BUDGET_MS = 45_000;

/** True while the step should keep going in this run. */
export const budget = () => {
  const end = Date.now() + BUDGET_MS;
  return () => !stop.requested && Date.now() < end;
};

export type ProcessState = { at: number; startedAt: number; rss: number; heap: number; heapLimit: number; cpuPercent: number; load: number[]; cpus: number; memFree: number; memTotal: number };
let cpu = { at: performance.now(), used: process.cpuUsage() };
/** Memory and CPU of this process and load of the machine. cpuPercent: since the previous call, 100 is one whole core. */
export function processState(): ProcessState {
  const now = { at: performance.now(), used: process.cpuUsage() };
  const busy = (now.used.user + now.used.system - cpu.used.user - cpu.used.system) / 1000;
  const cpuPercent = now.at - cpu.at > 1000 ? Math.round((100 * busy) / (now.at - cpu.at)) : 0;
  cpu = now;
  const { rss, heapUsed } = process.memoryUsage();
  return { at: Date.now(), startedAt: Math.round(Date.now() - process.uptime() * 1000), rss, heap: heapUsed, heapLimit: getHeapStatistics().heap_size_limit, cpuPercent, load: loadavg().map((n) => Math.round(n * 100) / 100), cpus: availableParallelism(), memFree: freemem(), memTotal: totalmem() };
}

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
