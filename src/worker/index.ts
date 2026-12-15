import { Worker, type Job } from "bullmq";
import { db } from "../server/db";
import { env } from "../server/env";
import { log } from "../server/log";
import { flushProviders, ProviderUnavailable } from "../server/providers/client";
import { queue, WORKER_NAMES, WORKERS, type JobData, type WorkerName } from "../server/queues";
import { redis } from "../server/redis";
import { exclusive, stop } from "./context";
import { exposureStep, vulnerabilityStep } from "./intelligence";
import { reactivationStep } from "./reactivation";
import * as steps from "./steps";

const PER_NETWORK = { discovery: steps.discoveryStep, indexer: steps.indexerStep, balance: steps.balanceStep, analysis: steps.analysisStep, reactivation: reactivationStep };
const GLOBAL = { price: () => steps.priceStep(), dormancy: () => steps.dormancyStep(), vulnerability: vulnerabilityStep, exposure: exposureStep };

async function run(name: WorkerName, data: JobData) {
  if (name in GLOBAL) return exclusive(name, GLOBAL[name as keyof typeof GLOBAL]);
  if (name === "analysis" && data.walletId) return steps.verifyOne(BigInt(data.walletId));
  const net = await db.blockchainNetwork.findUnique({ where: { key: data.network } });
  if (!net?.enabled || !net.implemented) return { skipped: "network is off" };
  return exclusive(`${name}:${net.key}`, () => PER_NETWORK[name as keyof typeof PER_NETWORK](net));
}

async function handle(name: WorkerName, job: Job<JobData>) {
  const started = Date.now();
  const state = `dw:worker:${name}${job.data.network ? `:${job.data.network}` : ""}`;
  try {
    const result = await run(name, job.data);
    if (result !== "busy" && !job.data.walletId) await redis().hset(state, { at: Date.now(), ms: Date.now() - started, ok: 1, result: JSON.stringify(result) });
    return result;
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (e instanceof ProviderUnavailable && job.data.walletId) throw e; // asked for by a person: the queue retries it
    if (e instanceof ProviderUnavailable) {
      // Expected with free sources. The checkpoint is safe and the next run continues.
      const result = { waiting: error.slice(0, 300) };
      await redis().hset(state, { at: Date.now(), ms: Date.now() - started, ok: 1, result: JSON.stringify(result) });
      return result;
    }
    await redis().hset(state, { at: Date.now(), ms: Date.now() - started, ok: 0, result: JSON.stringify({ error: error.slice(0, 300) }) });
    log.error({ worker: name, ...job.data, error }, "run failed");
    throw e;
  }
}

async function main() {
  const wanted = env().WORKERS.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = wanted.filter((w) => !WORKER_NAMES.includes(w as WorkerName));
  if (unknown.length) throw new Error(`Unknown workers: ${unknown.join(", ")}`);
  const names = wanted.length ? (wanted as WorkerName[]) : WORKER_NAMES;
  const networks = await db.blockchainNetwork.findMany({ where: { implemented: true } });

  const workers: Worker<JobData>[] = [];
  for (const name of names) {
    const spec = WORKERS[name];
    const targets = spec.perNetwork ? networks.map((n) => n.key) : [undefined];
    for (const network of targets) {
      await queue(name).upsertJobScheduler(`${name}:${network ?? "all"}`, { every: spec.everyMs }, { name, data: network ? { network } : {} });
    }
    // One slot per network, plus one so that a request from the interface never waits.
    workers.push(new Worker<JobData>(name, (job) => handle(name, job), { connection: redis().duplicate(), prefix: "dw", concurrency: targets.length + 1, lockDuration: 120_000 }));
  }
  const beat = setInterval(() => void redis().set("dw:heartbeat", Date.now(), "EX", 60), 15_000);
  await redis().set("dw:heartbeat", Date.now(), "EX", 60);
  const flush = setInterval(() => void flushProviders(), 20_000);
  log.info({ workers: names }, "workers started");

  const shutdown = async (signal: string) => {
    if (stop.requested) return;
    stop.requested = true;
    log.info({ signal }, "finishing current work");
    clearInterval(beat);
    clearInterval(flush);
    await Promise.all(workers.map((w) => w.close()));
    await flushProviders();
    await db.$disconnect();
    log.info("stopped");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((e) => { log.fatal({ err: e }, "could not start"); process.exit(1); });
