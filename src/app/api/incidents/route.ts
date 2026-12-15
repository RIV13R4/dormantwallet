import { audit, route } from "@/server/api";
import { addIncident, incidentQuery, incidentSchema, listIncidents } from "@/server/intelligence/records";

export const GET = route(({ req }) => listIncidents(incidentQuery.parse(Object.fromEntries(req.nextUrl.searchParams))));
export const POST = route(async ({ req, user, ip }) => {
  const i = await addIncident(incidentSchema.parse(await req.json()));
  await audit(user.id, "incident.create", { id: i.id, name: i.name, sourceUrl: i.sourceUrl }, ip);
  return { id: i.id };
}, { access: "ADMIN" });
