import { db } from "../db";
import { ProviderRejected, ProviderUnavailable } from "../providers/client";
import type { TextSource } from "./sync";

const PAUSE_MS = 15 * 60_000;
/**
 * ProviderClient only reads JSON. This one reads a web page with the same switch, pause, pace and daily quota,
 * and records its usage in the same tables. For sources asked a few times a day: one request at a time.
 */
export class TextClient implements TextSource {
  constructor(readonly key: string) {}

  async text(url: string): Promise<string> {
    const day = new Date(new Date().toISOString().slice(0, 10));
    const p = await db.provider.findUniqueOrThrow({ where: { key: this.key }, include: { usage: { where: { day } } } });
    if (!p.enabled || (p.coolUntil && p.coolUntil > new Date()) || (p.dailyQuota !== null && (p.usage[0]?.requests ?? 0) >= p.dailyQuota)) throw new ProviderUnavailable(`${this.key} is unavailable (disabled, cooling down or daily quota used)`);
    const wait = Math.max(p.lastOkAt?.getTime() ?? 0, p.lastErrorAt?.getTime() ?? 0) + p.minIntervalMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));

    const started = Date.now();
    let status = 0, body = "";
    try {
      const res = await fetch(url, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(60_000) });
      status = res.status;
      body = await res.text();
    } catch (e) { body = e instanceof Error ? e.message : String(e); }
    const ok = status >= 200 && status < 300;
    const error = ok ? null : `HTTP ${status || "network"}: ${body.replace(/\s+/g, " ").slice(0, 200)}`;
    const usage = { requests: 1, errors: ok ? 0 : 1, rateLimited: status === 429 ? 1 : 0, totalMs: BigInt(Date.now() - started) };
    const key = { providerId: p.id, day };
    await db.providerUsage.upsert({ where: { providerId_day: key }, create: { ...key, ...usage }, update: { requests: { increment: 1 }, errors: { increment: usage.errors }, rateLimited: { increment: usage.rateLimited }, totalMs: { increment: usage.totalMs } } });
    const refused = status >= 400 && status < 500 && status !== 429;
    await db.provider.update({ where: { id: p.id }, data: ok ? { lastOkAt: new Date(), coolUntil: null } : { lastErrorAt: new Date(), lastError: error, ...(!refused && { coolUntil: new Date(Date.now() + PAUSE_MS) }) } });
    if (ok) return body;
    throw refused ? new ProviderRejected(`${this.key}: ${error}`, status) : new ProviderUnavailable(`${this.key}: ${error}`);
  }
}
