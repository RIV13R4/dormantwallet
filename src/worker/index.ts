import { Worker, type Job } from "bullmq";
import { db } from "../server/db";
import { env } from "../server/env";
import { captureWarnings, log } from "../server/log";
import { flushProviders, ProviderUnavailable } from "../server/providers/client";
import { queue, WORKER_NAMES, WORKERS, type JobData, type WorkerName } from "../server/queues";
import { redis } from "../server/redis";
import { getSettings, type Settings } from "../server/settings";
import { exclusive, processState, stop } from "./context";
import { exposureStep, vulnerabilityStep } from "./intelligence";
import { reactivationStep } from "./reactivation";
import * as steps from "./steps";
import { traceJob } from "./trace";
import { ecdsaJob } from "./ecdsa";

const PER_NETWORK = { discovery: steps.discoveryStep, indexer: steps.indexerStep, balance: steps.balanceStep, analysis: steps.analysisStep, reactivation: reactivationStep };
const GLOBAL = { price: () => steps.priceStep(), dormancy: () => steps.dormancyStep(), vulnerability: vulnerabilityStep, exposure: exposureStep, maintenance: () => steps.maintenanceStep() };
const LOG_LINES = 500;

async function run(name: WorkerName, data: JobData, last: boolean) {
  if (name in GLOBAL) return exclusive(name, GLOBAL[name as keyof typeof GLOBAL]);
  if (name === "analysis" && data.trace) return traceJob(data.trace, last);
  if (name === "analysis" && data.ecdsa) return ecdsaJob(data.ecdsa);
  if (name === "analysis" && data.walletId) return steps.verifyOne(BigInt(data.walletId));
  const net = await db.blockchainNetwork.findUnique({ where: { key: data.network } });
  if (!net?.enabled || !net.implemented) return { skipped: "network is off" };
  return exclusive(`${name}:${net.key}`, () => PER_NETWORK[name as keyof typeof PER_NETWORK](net));
}

async function handle(name: WorkerName, job: Job<JobData>) {
  const started = Date.now();
  const asked = !!(job.data.walletId || job.data.trace); // by a person, not by the schedule
  const state = `dw:worker:${name}${job.data.network ? `:${job.data.network}` : ""}`;
  try {
    const result = await run(name, job.data, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
    if (result !== "busy" && !asked) await redis().hset(state, { at: Date.now(), ms: Date.now() - started, ok: 1, result: JSON.stringify(result) });
    return result;
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (e instanceof ProviderUnavailable && asked) throw e; // the queue retries it
    if (e instanceof ProviderUnavailable) {
      // Expected with free sources. The checkpoint is safe and the next run continues.
      const result = { waiting: error.slice(0, 300) };
      await redis().hset(state, { at: Date.now(), ms: Date.now() - started, ok: 1, result: JSON.stringify(result) });
      return result;
    }
    if (!job.data.trace) await redis().hset(state, { at: Date.now(), ms: Date.now() - started, ok: 0, result: JSON.stringify({ error: error.slice(0, 300) }) });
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

  captureWarnings((line) => {
    // While Redis is away the commands would pile up in memory. The service log still has every line.
    if (redis().status === "ready") void redis().multi().lpush("dw:logs", JSON.stringify(line)).ltrim("dw:logs", 0, LOG_LINES - 1).exec().catch(() => {});
  });

  let settings = await getSettings();
  const everyMs = (name: WorkerName, s: Settings) => (s.every[name] ? s.every[name] * 1000 : WORKERS[name].everyMs);
  const slots = (name: WorkerName, targets: number, s: Settings) => s.concurrency[name] ?? targets + 1;
  const running = new Map<WorkerName, { worker: Worker<JobData>; targets: (string | undefined)[] }>();
  const schedule = async (name: WorkerName, targets: (string | undefined)[], every: number) => {
    for (const network of targets) await queue(name).upsertJobScheduler(`${name}:${network ?? "all"}`, { every }, { name, data: network ? { network } : {} });
  };
  for (const name of names) {
    const spec = WORKERS[name];
    const targets = spec.perNetwork ? networks.map((n) => n.key) : [undefined];
    await schedule(name, targets, everyMs(name, settings));
    // One slot per network, plus one so that a request from the interface never waits.
    running.set(name, { targets, worker: new Worker<JobData>(name, (job) => handle(name, job), { connection: redis().duplicate(), prefix: "dw", concurrency: slots(name, targets.length, settings), lockDuration: 120_000 }) });
  }
  const alive = () => redis().multi().set("dw:heartbeat", Date.now(), "EX", 60).set("dw:process", JSON.stringify(processState()), "EX", 60).exec();
  const beat = setInterval(() => void alive(), 15_000);
  await alive();
  // Pace and slots changed in Settings apply without a restart. Only what changed is touched: setting a schedule again restarts its clock.
  const follow = setInterval(() => void (async () => {
    const next = await getSettings();
    for (const [name, { worker, targets }] of running) {
      if (everyMs(name, next) !== everyMs(name, settings)) {
        await schedule(name, targets, everyMs(name, next));
        log.info({ worker: name, everyMs: everyMs(name, next) }, "new frequency");
      }
      const n = slots(name, targets.length, next);
      if (worker.concurrency !== n) worker.concurrency = n;
    }
    settings = next;
  })().catch((e) => log.warn({ error: e instanceof Error ? e.message : String(e) }, "settings could not be applied")), 30_000);
  const flush = setInterval(() => void flushProviders(), 20_000);
  log.info({ workers: names }, "workers started");

  const shutdown = async (signal: string) => {
    if (stop.requested) return;
    stop.requested = true;
    log.info({ signal }, "finishing current work");
    clearInterval(beat);
    clearInterval(flush);
    clearInterval(follow);
    await Promise.all([...running.values()].map((r) => r.worker.close()));
    await flushProviders();
    await db.$disconnect();
    log.info("stopped");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((e) => { log.fatal({ err: e }, "could not start"); process.exit(1); });
