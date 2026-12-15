import { z } from "zod";
import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";
import { redis } from "@/server/redis";
const body = z.object({ enabled: z.boolean() });
export const PATCH = route(async ({ req, params, user, ip }) => {
  const { enabled } = body.parse(await req.json());
  const n = await db.blockchainNetwork.findUniqueOrThrow({ where: { key: params.key } });
  if (enabled && !n.implemented) throw new ApiError(409, "NOT_BUILT", "This network has no adapter yet.");
  await db.blockchainNetwork.update({ where: { id: n.id }, data: { enabled } });
  await redis().del("dw:cache:networks", "dw:cache:dashboard");
  await audit(user.id, "network.update", { key: n.key, enabled }, ip);
}, { access: "ADMIN" });
