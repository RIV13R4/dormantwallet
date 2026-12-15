import { audit, route } from "@/server/api";
import { assessmentSchema, linkEvidence } from "@/server/intelligence/records";

/** The only way in: a person, an https address and a statement about this wallet. Nothing automatic writes here. */
export const POST = route(async ({ req, user, ip }) => {
  const a = assessmentSchema.parse(await req.json());
  const r = await linkEvidence(a, user.username);
  await audit(user.id, "assessment.create", { id: r.id.toString(), ...a }, ip);
  return { id: r.id };
}, { access: "ADMIN" });
