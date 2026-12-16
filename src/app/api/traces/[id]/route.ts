import { Prisma } from "@prisma/client";
import { z } from "zod";
import { normalizeAddress } from "@/server/adapters/registry";
import { ApiError, audit, limit, route } from "@/server/api";
import { db } from "@/server/db";
import { runTrace } from "@/server/queues";
import { MAX_OPENED } from "@/server/tracer/types";
import { findTrace, viewTrace } from "@/server/tracer/view";

const missing = () => new ApiError(404, "NOT_FOUND", "This investigation does not exist.");
const min = z.coerce.number().min(0).max(1e9).catch(0);
export const GET = route(async ({ req, params }) => {
  const v = await viewTrace(params.id, min.parse(req.nextUrl.searchParams.get("min") ?? 0));
  if (!v) throw missing();
  return v;
});

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), address: z.string().min(20).max(120) }),
  z.object({ action: z.literal("follow"), direction: z.enum(["BACK", "FORWARD"]), hops: z.number().int().min(1).max(4), width: z.number().int().min(1).max(5) }),
]);
export const POST = route(async ({ req, params, user }) => {
  const b = action.parse(await req.json());
  const t = await findTrace(params.id);
  if (!t) throw missing();
  await limit(`trace-step:${user.id}`, 60, 600);
  if (b.action === "follow") {
    // One trail at a time, also when two people press at once.
    // A trail without news for a quarter of an hour was lost with its queue, so it does not block a new one.
    const { count } = await db.trace.updateMany({ where: { id: t.id, OR: [{ running: null }, { updatedAt: { lt: new Date(Date.now() - 900_000) } }] }, data: { running: "Waiting for its turn", error: null } });
    if (!count) throw new ApiError(409, "RUNNING", "A trail is already being followed.");
    await runTrace({ id: t.id, follow: { direction: b.direction, hops: b.hops, width: b.width } });
    return;
  }
  const address = normalizeAddress(t.network.key, b.address);
  if (!address) throw new ApiError(400, "BAD_ADDRESS", "That is not a valid address on this network.");
  if (!t.opened.includes(address) && new Set(t.opened).size >= MAX_OPENED) throw new ApiError(409, "FULL", `An investigation holds up to ${MAX_OPENED} opened addresses. Start another one from here.`);
  await db.traceReading.updateMany({ where: { networkId: t.networkId, address, data: { equals: Prisma.DbNull } }, data: { error: null } });
  if (!t.opened.includes(address)) await db.trace.update({ where: { id: t.id }, data: { opened: { push: address }, error: null } });
  await runTrace({ id: t.id, address });
});

const edit = z.object({ title: z.string().trim().max(120).optional(), notes: z.string().max(20_000).optional() });
export const PATCH = route(async ({ req, params }) => {
  const t = await findTrace(params.id);
  if (!t) throw missing();
  await db.trace.update({ where: { id: t.id }, data: edit.parse(await req.json()) });
});
export const DELETE = route(async ({ params, user, ip }) => {
  const t = await findTrace(params.id);
  if (!t) throw missing();
  if (user.role !== "ADMIN" && t.createdBy !== user.username) throw new ApiError(403, "FORBIDDEN", "Only an administrator or who started it can delete it.");
  await db.trace.delete({ where: { id: t.id } });
  await audit(user.id, "trace.delete", { network: t.network.key, address: t.address }, ip);
});
