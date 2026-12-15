import type { HttpClient } from "@/server/providers/client";

type Route = (url: string, body?: unknown) => unknown;
export class FakeClient implements HttpClient {
  calls: string[] = [];
  up = true;
  constructor(readonly key: string, private readonly route: Route) {}
  async available() { return this.up; }
  async get<T>(url: string) { this.calls.push(url); return (await this.route(url)) as T; }
  async post<T>(url: string, body: unknown) { this.calls.push(url); return (await this.route(url, body)) as T; }
}
export const off = (key: string) => new FakeClient(key, (u) => { throw new Error(`unexpected request ${u}`); });
