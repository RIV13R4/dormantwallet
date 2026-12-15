import { z } from "zod";
import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";
const body = z.object({ action: z.enum(["pause", "resume", "cancel"]) });
const RULES = { pause: { from: ["RUNNING"], to: "PAUSED" }, resume: { from: ["PAUSED", "FAILED"], to: "RUNNING" }, cancel: { from: ["RUNNING", "PAUSED", "FAILED"], to: "CANCELLED" } } as const;
export const PATCH = route(async ({ req, params, user, ip }) => {
  const { action } = body.parse(await req.json());
  const { from, to } = RULES[action];
  const r = await db.scanJob.updateMany({ where: { id: Number(params.id) || 0, status: { in: [...from] } }, data: { status: to, ...(action === "resume" && { failures: 0, lastError: null }), ...(action === "cancel" && { finishedAt: new Date() }) } });
  if (!r.count) throw new ApiError(409, "BAD_STATE", "The scan is not in a state that allows this.");
  await audit(user.id, `scan.${action}`, { id: params.id }, ip);
}, { access: "ADMIN" });
