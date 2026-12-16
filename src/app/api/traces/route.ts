import { z } from "zod";
import { normalizeAddress } from "@/server/adapters/registry";
import { ApiError, audit, limit, route } from "@/server/api";
import { db } from "@/server/db";
import { runTrace } from "@/server/queues";
import { TRACEABLE } from "@/server/tracer/types";
import { listTraces } from "@/server/tracer/view";

export const GET = route(async () => ({ items: await listTraces() }));

const body = z.object({ network: z.string().max(30), address: z.string().min(20).max(120), hops: z.number().int().min(0).max(4).default(0) });
/** Starts an investigation. hops: steps back to follow by itself. */
export const POST = route(async ({ req, user, ip }) => {
  const b = body.parse(await req.json());
  if (!TRACEABLE.includes(b.network)) throw new ApiError(400, "NOT_TRACEABLE", "No free source lists the transfers of this network.");
  const address = normalizeAddress(b.network, b.address);
  if (!address) throw new ApiError(400, "BAD_ADDRESS", "That is not a valid address on this network.");
  await limit(`trace:${user.id}`, 30, 600);
  const net = await db.blockchainNetwork.findUniqueOrThrow({ where: { key: b.network } });
  const t = await db.trace.create({ data: { networkId: net.id, address, createdBy: user.username, opened: [address], ...(b.hops && { running: "Waiting for its turn" }) } });
  await runTrace(b.hops ? { id: t.id, follow: { direction: "BACK", hops: b.hops, width: 3 } } : { id: t.id, address });
  await audit(user.id, "trace.create", { network: b.network, address }, ip);
  return { id: t.id };
});
