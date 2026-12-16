import { db } from "../db";
import { log } from "../log";

/** The provider cannot be used right now (disabled, cooling down, quota used). Not the block's or wallet's fault. */
export class ProviderUnavailable extends Error {}
/** The provider answered, refusing this particular request. */
export class ProviderRejected extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** What adapters depend on. Tests pass a fake. */
export interface HttpClient {
  readonly key: string;
  get<T>(url: string): Promise<T>;
  post<T>(url: string, body: unknown): Promise<T>;
  available(): Promise<boolean>;
}

const REFRESH_MS = 30_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date(new Date().toISOString().slice(0, 10));

type Config = { id: number; enabled: boolean; minIntervalMs: number; dailyQuota: number | null };
const zero = () => ({ requests: 0, errors: 0, rateLimited: 0, totalMs: 0 });

/**
 * One instance per provider per process: spaces requests, enforces the daily quota, backs off when the
 * provider complains and records usage. Run all workers that use one provider in the same process.
 */
export class ProviderClient implements HttpClient {
  private config?: Config;
  private loadedAt = 0;
  private nextSlot = 0;
  private coolUntil = 0;
  private strikes = 0;
  private usedToday = 0;
  private pending = zero();
  private lastOkAt?: Date;
  private lastError?: { at: Date; message: string };

  constructor(readonly key: string, private readonly headers: Record<string, string> = {}) { registry.add(this); }

  private async load(): Promise<Config> {
    if (this.config && Date.now() - this.loadedAt < REFRESH_MS) return this.config;
    this.loadedAt = Date.now();
    await this.flush();
    const p = await db.provider.findUniqueOrThrow({ where: { key: this.key }, include: { usage: { where: { day: today() } } } });
    this.usedToday = p.usage[0]?.requests ?? 0;
    if (!this.config) this.coolUntil = p.coolUntil?.getTime() ?? 0;
    return (this.config = p);
  }

  async available(): Promise<boolean> {
    const c = await this.load();
    return c.enabled && Date.now() >= this.coolUntil && (c.dailyQuota === null || this.usedToday < c.dailyQuota);
  }

  get<T>(url: string) { return this.request<T>(url); }
  post<T>(url: string, body: unknown) {
    return this.request<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }

  private async request<T>(url: string, init: RequestInit = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      if (!(await this.available())) throw new ProviderUnavailable(`${this.key} is unavailable (disabled, cooling down or daily quota used)`);
      const now = Date.now();
      const slot = Math.max(now, this.nextSlot);
      this.nextSlot = slot + this.config!.minIntervalMs;
      if (slot > now) await sleep(slot - now);
      // Requests that were already in line when the provider asked for a pause do not go out: each one would lengthen it.
      if (Date.now() < this.coolUntil) throw new ProviderUnavailable(`${this.key} is cooling down`);

      const started = Date.now();
      this.pending.requests++;
      this.usedToday++;
      let status = 0;
      let text = "";
      try {
        const res = await fetch(url, { ...init, headers: { accept: "application/json", ...this.headers, ...(init.headers as object) }, signal: AbortSignal.timeout(60_000) });
        status = res.status;
        text = await res.text();
      } catch (e) {
        status = 0;
        text = e instanceof Error ? e.message : String(e);
      }
      this.pending.totalMs += Date.now() - started;

      if (status >= 200 && status < 300) {
        try {
          const json = JSON.parse(text) as T;
          this.strikes = 0;
          this.lastOkAt = new Date();
          return json;
        } catch { text = `Unreadable answer: ${text.slice(0, 120)}`; status = 502; }
      }
      const message = `HTTP ${status || "network"}: ${text.replace(/\s+/g, " ").slice(0, 200)}`;
      this.pending.errors++;
      this.lastError = { at: new Date(), message };
      if (status === 429 || status === 402 || (status === 403 && /limit|rate|captcha|cloudflare/i.test(text))) {
        this.pending.rateLimited++;
        this.cool(message);
        throw new ProviderUnavailable(`${this.key}: ${message}`);
      }
      if (status >= 400 && status < 500) throw new ProviderRejected(`${this.key}: ${message}`, status);
      if (attempt >= 2) {
        this.cool(message);
        throw new ProviderUnavailable(`${this.key}: ${message}`);
      }
      await sleep(1500 * 2 ** attempt);
    }
  }

  private cool(message: string) {
    // Several answers on the way can bring the same complaint. It counts once.
    if (Date.now() < this.coolUntil) return;
    const ms = Math.min(15 * 60_000, 30_000 * 2 ** this.strikes++);
    this.coolUntil = Date.now() + ms;
    log.warn({ provider: this.key, pauseSeconds: ms / 1000, message }, "provider paused");
  }

  async flush() {
    if (!this.config || !this.pending.requests) return;
    const p = this.pending;
    this.pending = zero();
    const key = { providerId: this.config.id, day: today() };
    await db.providerUsage.upsert({
      where: { providerId_day: key },
      create: { ...key, ...p, totalMs: BigInt(p.totalMs) },
      update: { requests: { increment: p.requests }, errors: { increment: p.errors }, rateLimited: { increment: p.rateLimited }, totalMs: { increment: p.totalMs } },
    });
    await db.provider.update({
      where: { id: this.config.id },
      data: {
        ...(this.lastOkAt && { lastOkAt: this.lastOkAt }),
        ...(this.lastError && { lastErrorAt: this.lastError.at, lastError: this.lastError.message }),
        coolUntil: this.coolUntil > Date.now() ? new Date(this.coolUntil) : null,
      },
    });
  }
}

const registry = new Set<ProviderClient>();
const shared = new Map<string, ProviderClient>();
/** The client of a source in this process. Always shared: a second one would keep its own pace and ask twice as fast. */
export function providerClient(key: string): ProviderClient {
  if (!shared.has(key)) shared.set(key, new ProviderClient(key));
  return shared.get(key)!;
}
export const flushProviders = () => Promise.all([...registry].map((p) => p.flush().catch((e) => log.error({ err: e }, "usage flush failed"))));
