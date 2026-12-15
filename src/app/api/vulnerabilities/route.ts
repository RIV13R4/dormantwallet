import { audit, route } from "@/server/api";
import { addVulnerability, listVulnerabilities, vulnerabilityQuery, vulnerabilitySchema } from "@/server/intelligence/records";

export const GET = route(({ req }) => listVulnerabilities(vulnerabilityQuery.parse(Object.fromEntries(req.nextUrl.searchParams))));
export const POST = route(async ({ req, user, ip }) => {
  const v = await addVulnerability(vulnerabilitySchema.parse(await req.json()));
  await audit(user.id, "vulnerability.create", { id: v.id, identifier: v.identifier, evidenceUrl: v.evidenceUrl }, ip);
  return { id: v.id };
}, { access: "ADMIN" });
