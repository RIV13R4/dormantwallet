import { z } from "zod";
import { ApiError, route } from "@/server/api";
import { db } from "@/server/db";
const body = z.object({ read: z.boolean() });
export const PATCH = route(async ({ req, params }) => {
  const { read } = body.parse(await req.json());
  const r = /^\d{1,18}$/.test(params.id) ? await db.alert.updateMany({ where: { id: BigInt(params.id) }, data: { readAt: read ? new Date() : null } }) : { count: 0 };
  if (!r.count) throw new ApiError(404, "NOT_FOUND", "Alert not found.");
}, { access: "ADMIN" });
