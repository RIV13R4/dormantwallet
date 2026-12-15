import { z } from "zod";
import { audit, route } from "@/server/api";
import { db } from "@/server/db";
const body = z.object({ enabled: z.boolean(), minIntervalMs: z.number().int().min(50).max(600_000), dailyQuota: z.number().int().min(0).max(10_000_000).nullable() }).partial();
export const PATCH = route(async ({ req, params, user, ip }) => {
  const data = body.parse(await req.json());
  await db.provider.update({ where: { key: params.key }, data });
  await audit(user.id, "provider.update", { key: params.key, ...data }, ip);
}, { access: "ADMIN" });
