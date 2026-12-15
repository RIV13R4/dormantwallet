import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";
import { editIncident, getIncident, incidentSchema, recordId, reviewSchema } from "@/server/intelligence/records";

export const GET = route(async ({ params }) => { const i = await getIncident(params.id); if (!i) throw new ApiError(404, "NOT_FOUND", "Not found."); return i; });
export const PATCH = route(async ({ req, params, user, ip }) => {
  const data = reviewSchema.parse(await req.json());
  const i = await db.securityIncident.update({ where: { id: recordId(params.id) }, data });
  await audit(user.id, "incident.review", { name: i.name, ...data }, ip);
}, { access: "ADMIN" });
export const PUT = route(async ({ req, params, user, ip }) => {
  const data = incidentSchema.parse(await req.json());
  await editIncident(params.id, data);
  await audit(user.id, "incident.edit", { id: params.id, ...data }, ip);
}, { access: "ADMIN" });
