import { ApiError, audit, route } from "@/server/api";
import { db } from "@/server/db";

export const DELETE = route(async ({ params, user, ip }) => {
  if (!/^\d{1,18}$/.test(params.id)) throw new ApiError(404, "NOT_FOUND", "Not found.");
  const a = await db.walletRiskAssessment.delete({ where: { id: BigInt(params.id) } });
  // The whole record goes to the audit log, so that what was withdrawn can still be explained.
  await audit(user.id, "assessment.delete", { id: params.id, walletId: a.walletId.toString(), vulnerabilityId: a.vulnerabilityId, incidentId: a.incidentId, evidenceUrl: a.evidenceUrl, note: a.note, createdBy: a.createdBy, createdAt: a.createdAt.toISOString() }, ip);
}, { access: "ADMIN" });
