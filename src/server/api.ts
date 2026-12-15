import type { User } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { currentUser } from "./auth";
import { db } from "./db";
import { env } from "./env";
import { log } from "./log";
import { redis } from "./redis";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

/** Plain JSON: big integers, decimals and dates become text, so no digit is lost. */
export function plain<T>(value: T): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toFixed();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}

export const clientIp = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";

export async function limit(key: string, max: number, seconds: number) {
  const k = `dw:limit:${key}`;
  const n = await redis().incr(k);
  if (n === 1) await redis().expire(k, seconds);
  if (n > max) throw new ApiError(429, "RATE_LIMITED", "Too many requests. Wait a moment and try again.");
}

export const audit = (userId: string | null, action: string, detail?: unknown, ip?: string) =>
  db.auditLog.create({ data: { userId, action, detail: (detail ?? undefined) as Prisma.InputJsonValue | undefined, ip } });

type Params = Record<string, string>;
type Context = { params: Promise<Params> };
type Args = { req: NextRequest; params: Params; user: User; ip: string };
type Options = { access?: "PUBLIC" | "VIEWER" | "ADMIN" };

/** Every route goes through here: origin check, session, role, rate limit and uniform errors. */
export function route(handler: (a: Args) => Promise<unknown>, { access = "VIEWER" }: Options = {}) {
  return async (req: NextRequest, ctx: Context) => {
    try {
      const ip = clientIp(req);
      if (!["GET", "HEAD"].includes(req.method) && req.headers.get("origin") !== new URL(env().APP_ORIGIN).origin) throw new ApiError(403, "BAD_ORIGIN", "Request refused: unexpected origin.");
      const user = access === "PUBLIC" ? null : await currentUser();
      if (access !== "PUBLIC" && !user) throw new ApiError(401, "UNAUTHENTICATED", "Sign in first.");
      if (access === "ADMIN" && user!.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Only an administrator can do this.");
      await limit(`api:${user?.id ?? ip}`, 240, 60);
      const result = await handler({ req, params: await ctx.params, user: user!, ip });
      return result instanceof Response ? result : NextResponse.json(plain(result) ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) return fail(e.status, e.code, e.message);
      if (e instanceof ZodError) return fail(400, "INVALID", e.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`).join("; "));
      if (e instanceof SyntaxError) return fail(400, "INVALID", "The request is not valid JSON.");
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return fail(404, "NOT_FOUND", "Not found.");
      log.error({ err: e, path: req.nextUrl.pathname }, "request failed");
      return fail(500, "INTERNAL", "Something failed on the server. The details are in its log.");
    }
  };
}
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });
