import { Queue } from "bullmq";
import { redis } from "./redis";

export const WORKERS = {
  discovery: { title: "Discovery", purpose: "Follows new blocks and notices movements of known wallets", everyMs: 30_000, perNetwork: true },
  indexer: { title: "Historical indexer", purpose: "Reads past blocks and registers the addresses in them", everyMs: 5_000, perNetwork: true },
  balance: { title: "Balance", purpose: "Reads and rechecks balances", everyMs: 5_000, perNetwork: true },
  analysis: { title: "Transaction analysis", purpose: "Reads the history of wallets above the minimum balance", everyMs: 5_000, perNetwork: true },
  dormancy: { title: "Dormancy", purpose: "Updates classes and scores as time passes", everyMs: 6 * 3_600_000, perNetwork: false },
  reactivation: { title: "Reactivation", purpose: "Rechecks classified wallets on networks whose blocks are too many to read", everyMs: 60_000, perNetwork: true },
  price: { title: "Price", purpose: "Reads EUR and USD prices and revalues balances", everyMs: 10 * 60_000, perNetwork: false },
  vulnerability: { title: "Vulnerability", purpose: "Updates the library of published wallet software vulnerabilities", everyMs: 6 * 3_600_000, perNetwork: false },
  exposure: { title: "Exposure", purpose: "Updates the library of publicly documented incidents", everyMs: 12 * 3_600_000, perNetwork: false },
} as const;
export type WorkerName = keyof typeof WORKERS;
export const WORKER_NAMES = Object.keys(WORKERS) as WorkerName[];
/** Checks requested from the interface. They survive a source that is resting. */
export const verifyWallet = (id: bigint) =>
  queue("analysis").add("verify", { walletId: id.toString() }, { priority: 1, attempts: 10, backoff: { type: "fixed", delay: 20_000 } });
export type JobData = { network?: string; walletId?: string };

const g = globalThis as unknown as { dwQueues?: Map<WorkerName, Queue<JobData>> };
export function queue(name: WorkerName): Queue<JobData> {
  const all = (g.dwQueues ??= new Map());
  if (!all.has(name)) {
    all.set(name, new Queue<JobData>(name, { connection: redis(), prefix: "dw", defaultJobOptions: { removeOnComplete: 100, removeOnFail: 300 } }));
  }
  return all.get(name)!;
}
