import { Queue } from "bullmq";
import { redis } from "./redis";

const S = 1000, MIN = 60 * S, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** everyMs: normal pace. minMs and maxMs: limits of what Settings accepts. */
export const WORKERS = {
  discovery: { title: "Discovery", purpose: "Follows new blocks and notices movements of known wallets", everyMs: 30 * S, minMs: 10 * S, maxMs: HOUR, perNetwork: true },
  indexer: { title: "Historical indexer", purpose: "Reads past blocks and registers the addresses in them", everyMs: 5 * S, minMs: 2 * S, maxMs: HOUR, perNetwork: true },
  balance: { title: "Balance", purpose: "Reads and rechecks balances", everyMs: 5 * S, minMs: 2 * S, maxMs: HOUR, perNetwork: true },
  analysis: { title: "Transaction analysis", purpose: "Reads the history of wallets above the minimum balance", everyMs: 5 * S, minMs: 2 * S, maxMs: HOUR, perNetwork: true },
  dormancy: { title: "Dormancy", purpose: "Updates classes and scores as time passes", everyMs: 6 * HOUR, minMs: HOUR, maxMs: 7 * DAY, perNetwork: false },
  reactivation: { title: "Reactivation", purpose: "Rechecks classified wallets on networks whose blocks are too many to read", everyMs: MIN, minMs: 30 * S, maxMs: DAY, perNetwork: true },
  price: { title: "Price", purpose: "Reads EUR and USD prices and revalues balances", everyMs: 10 * MIN, minMs: 5 * MIN, maxMs: DAY, perNetwork: false },
  vulnerability: { title: "Vulnerability", purpose: "Updates the library of published wallet software vulnerabilities", everyMs: 6 * HOUR, minMs: HOUR, maxMs: 7 * DAY, perNetwork: false },
  exposure: { title: "Exposure", purpose: "Updates the library of publicly documented incidents", everyMs: 12 * HOUR, minMs: HOUR, maxMs: 7 * DAY, perNetwork: false },
  maintenance: { title: "Cleaning", purpose: "Deletes old records, only as the retention settings say", everyMs: DAY, minMs: HOUR, maxMs: 7 * DAY, perNetwork: false },
} as const;
export type WorkerName = keyof typeof WORKERS;
export const WORKER_NAMES = Object.keys(WORKERS) as WorkerName[];
/** Checks requested from the interface. They survive a source that is resting. */
export const verifyWallet = (id: bigint) =>
  queue("analysis").add("verify", { walletId: id.toString() }, { priority: 1, attempts: 10, backoff: { type: "fixed", delay: 20_000 } });
/** Work of the Wallet Tracer. It uses the analysis queue because it shares its sources. */
export type TraceJob = { id: number; address?: string; follow?: { direction: "BACK" | "FORWARD"; hops: number; width: number } };
export const runTrace = (trace: TraceJob) =>
  queue("analysis").add("trace", { trace }, { priority: 1, attempts: 15, backoff: { type: "fixed", delay: 20_000 } });
/** ECDSA signature analysis for one address. */
export type EcdsaJob = { analysisId: number };
export const runEcdsa = (analysisId: number) =>
  queue("analysis").add("ecdsa", { ecdsa: { analysisId } }, { priority: 2, attempts: 3, backoff: { type: "fixed", delay: 15_000 } });
export type JobData = { network?: string; walletId?: string; trace?: TraceJob; ecdsa?: EcdsaJob };

const g = globalThis as unknown as { dwQueues?: Map<WorkerName, Queue<JobData>> };
/** Runs of the schedule are never repeated by hand: the next one continues from the checkpoint. */
export const requested = (job: { repeatJobKey?: string }) => !job.repeatJobKey;
export const QUEUE_ACTIONS = ["pause", "resume", "retry", "clear"] as const;
export async function manageQueue(name: WorkerName, action: (typeof QUEUE_ACTIONS)[number]) {
  const q = queue(name);
  if (action === "pause") return void (await q.pause());
  if (action === "resume") return void (await q.resume());
  if (action === "clear") return { removed: (await q.clean(0, 1000, "failed")).length };
  const failed = (await q.getFailed(0, 999)).filter(requested);
  // The same wallet may have failed several times. Once is enough, with all its attempts again: the source may still be resting.
  const seen = new Set<string>();
  let retried = 0;
  for (const job of failed) {
    const key = JSON.stringify(job.data);
    if (seen.has(key)) await job.remove();
    else { seen.add(key); await job.retry("failed", { resetAttemptsMade: true }); retried++; }
  }
  return { retried };
}

export function queue(name: WorkerName): Queue<JobData> {
  const all = (g.dwQueues ??= new Map());
  if (!all.has(name)) {
    all.set(name, new Queue<JobData>(name, { connection: redis(), prefix: "dw", defaultJobOptions: { removeOnComplete: 100, removeOnFail: 300 } }));
  }
  return all.get(name)!;
}
