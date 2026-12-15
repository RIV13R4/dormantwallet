import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ db: { provider: { findUniqueOrThrow: async () => ({ id: 1, enabled: true, minIntervalMs: 20, dailyQuota: null, coolUntil: null, usage: [] }) } } }));
const { ProviderClient, ProviderUnavailable } = await import("@/server/providers/client");
afterEach(() => vi.unstubAllGlobals());

it("stops the requests already in line when the provider asks for a pause", async () => {
  const fetch = vi.fn(async () => new Response("slow down", { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  const c = new ProviderClient("p");
  const r = await Promise.allSettled(Array.from({ length: 6 }, () => c.get("http://x")));
  expect(r.every((x) => x.status === "rejected" && x.reason instanceof ProviderUnavailable)).toBe(true);
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(2);
  expect(await c.available()).toBe(false);
});
