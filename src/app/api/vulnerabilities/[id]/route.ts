import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";
import { editVulnerability, getVulnerability, recordId, reviewSchema, vulnerabilitySchema } from "@/server/intelligence/records";

export const GET = route(async ({ params }) => { const v = await getVulnerability(params.id); if (!v) throw new ApiError(404, "NOT_FOUND", "Not found."); return v; });
/** Review: allowed on every record, and never overwritten by synchronising. */
export const PATCH = route(async ({ req, params, user, ip }) => {
  const data = reviewSchema.parse(await req.json());
  const v = await db.vulnerability.update({ where: { id: recordId(params.id) }, data });
  await audit(user.id, "vulnerability.review", { identifier: v.identifier, ...data }, ip);
}, { access: "ADMIN" });
/** Content: only of records written by hand. */
export const PUT = route(async ({ req, params, user, ip }) => {
  const data = vulnerabilitySchema.parse(await req.json());
  await editVulnerability(params.id, data);
  await audit(user.id, "vulnerability.edit", { id: params.id, ...data }, ip);
}, { access: "ADMIN" });
