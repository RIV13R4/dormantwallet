import { z } from "zod";
import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";
import { countHeights } from "@/server/domain/passes";
import { scans, workers } from "@/server/services/overview";

export const GET = route(async () => ({ items: await scans(), workers: await workers() }));
const height = z.number().int().min(0).max(2_000_000_000);
const body = z.object({ network: z.string().max(30), from: height, to: height, step: z.number().int().min(1).max(1_000_000) }).refine((b) => b.from <= b.to, "The start must not be after the end");
export const POST = route(async ({ req, user, ip }) => {
  const b = body.parse(await req.json());
  const net = await db.blockchainNetwork.findUniqueOrThrow({ where: { key: b.network } });
  if (!net.implemented || !net.enabled) throw new ApiError(409, "NETWORK_OFF", "This network is not active.");
  if (!net.tipHeight || b.to > net.tipHeight) throw new ApiError(400, "INVALID", `The last known block is ${net.tipHeight ?? "not known yet"}.`);
  const job = await db.scanJob.create({ data: { networkId: net.id, fromHeight: b.from, toHeight: b.to, step: b.step, blocksTotal: countHeights(b.from, b.to, b.step), checkpoint: { create: { nextHeight: b.from } } } });
  await audit(user.id, "scan.create", b, ip);
  return { id: job.id };
}, { access: "ADMIN" });
