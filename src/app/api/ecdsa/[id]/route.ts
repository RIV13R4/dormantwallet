import { ApiError, audit, plain, route } from "@/server/api";
import { db } from "@/server/db";

async function get(id: string) {
  const a = await db.ecdsaAnalysis.findUnique({
    where: { id: parseInt(id) },
    include: { network: { select: { key: true, name: true } } },
  });
  if (!a) throw new ApiError(404, "NOT_FOUND", "Analysis not found.");
  return a;
}

export const GET = route(async ({ params }) => {
  const a = await get(params.id);
  // Mark as viewed so the badge clears
  if (a.status === "DONE" && !a.viewedAt) {
    await db.ecdsaAnalysis.update({ where: { id: a.id }, data: { viewedAt: new Date() } });
  }
  return plain(a);
});

export const DELETE = route(async ({ params, user, ip }) => {
  const a = await get(params.id);
  await db.ecdsaAnalysis.delete({ where: { id: a.id } });
  await audit(user.id, "ecdsa.delete", { id: a.id }, ip);
});
