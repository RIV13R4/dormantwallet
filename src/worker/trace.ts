import type { Prisma } from "@prisma/client";
import { db } from "../server/db";
import { log } from "../server/log";
import { ProviderUnavailable } from "../server/providers/client";
import type { TraceJob } from "../server/queues";
import { nextSteps, pairs } from "../server/tracer/graph";
import { knownFor, optional, syncNames, syncOfac } from "../server/tracer/known";
import { readTransfers } from "../server/tracer/read";
import { MAX_OPENED, type Reading } from "../server/tracer/types";
import { prices } from "../server/tracer/view";
import { stop } from "./context";

/** Within this time an address is not read again. It also lets an interrupted trail continue where it was. */
const FRESH_MS = 12 * 3_600_000;
type Net = { id: number; key: string };
type Read = (network: string, address: string) => Promise<Reading>;

async function reading(net: Net, address: string, read: Read): Promise<Reading | null> {
  const key = { networkId: net.id, address };
  const have = await db.traceReading.findUnique({ where: { networkId_address: key } });
  if (have?.data && !have.error && Date.now() - have.readAt.getTime() < FRESH_MS) return have.data as unknown as Reading;
  if (stop.requested) throw new ProviderUnavailable("The workers are stopping");
  try {
    const r = await read(net.key, address);
    const data = { data: r as unknown as Prisma.InputJsonValue, error: null, readAt: new Date() };
    await db.traceReading.upsert({ where: { networkId_address: key }, create: { ...key, ...data }, update: data });
    return r;
  } catch (e) {
    if (e instanceof ProviderUnavailable) throw e;
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    log.warn({ network: net.key, error }, "an address could not be read for the tracer");
    await db.traceReading.upsert({ where: { networkId_address: key }, create: { ...key, error }, update: { error, readAt: new Date() } });
    return (have?.data as unknown as Reading) ?? null;
  }
}

/** Opens one address, or follows the largest payers or receivers for some steps. Runs again from stored readings after a pause. */
export async function traceJob(job: TraceJob, last = false, read: Read = readTransfers) {
  const trace = await db.trace.findUnique({ where: { id: job.id }, include: { network: true } });
  if (!trace) return { skipped: "deleted" };
  const net = trace.network, where = { id: trace.id };
  const say = (running: string | null) => db.trace.updateMany({ where, data: { running } });
  try {
    await syncOfac(net).catch(optional);
    const price = await prices(net);
    const open = async (address: string) => {
      const r = await reading(net, address, read);
      if (r) await syncNames(net, pairs(r.transfers, price).slice(0, 120).flatMap((e) => (e.from === address ? [e.to] : [e.from])).concat(address).filter((a) => a.startsWith("0x"))).catch(optional);
      return r;
    };
    let count = 0;
    if (job.address) { await open(job.address); count++; }
    if (job.follow) {
      const { direction, hops, width } = job.follow;
      const opened = new Set(trace.opened);
      const done = new Set<string>();
      let level = [{ address: trace.address, limit: direction === "BACK" ? Infinity : 0 }];
      for (let hop = 0; hop <= hops && level.length; hop++) {
        const next = new Map<string, number>();
        for (const x of level) {
          if (done.has(x.address)) continue;
          if (!opened.has(x.address)) {
            if (opened.size >= MAX_OPENED) break;
            opened.add(x.address);
            // Atomic, because a person may be opening another address at the same time.
            if (!(await db.trace.updateMany({ where, data: { opened: { push: x.address } } })).count) return { skipped: "deleted" };
          }
          await say(`Step ${hop} of ${hops}: reading ${x.address}`);
          const r = await open(x.address);
          done.add(x.address);
          count++;
          if (!r || hop === hops || (r.busy && x.address !== trace.address)) continue;
          const known = await knownFor(net, [...new Set(r.transfers.flatMap((t) => [t.from, t.to]))].filter((a) => a !== null));
          for (const s of nextSteps(r, x.address, { direction, limit: x.limit, width, price, known })) if (!done.has(s.address)) {
            const before = next.get(s.address);
            next.set(s.address, before === undefined ? s.limit : direction === "BACK" ? Math.max(before, s.limit) : Math.min(before, s.limit));
          }
        }
        level = [...next].map(([address, limit]) => ({ address, limit }));
      }
    }
    await db.trace.updateMany({ where, data: { ...(job.follow && { running: null }), error: null } });
    return { read: count };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const retry = e instanceof ProviderUnavailable && !last;
    if (retry) { if (job.follow) await say("Waiting for a free source that is resting. It continues by itself."); }
    else {
      await db.trace.updateMany({ where, data: { ...(job.follow && { running: null }), error: `Stopped: ${message}`.slice(0, 300) } });
      if (job.address) await db.traceReading.upsert({ where: { networkId_address: { networkId: net.id, address: job.address } }, create: { networkId: net.id, address: job.address, error: message.slice(0, 300) }, update: { error: message.slice(0, 300) } });
    }
    throw e;
  }
}
