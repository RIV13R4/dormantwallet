import { audit, limit, route } from "@/server/api";
import { download, libraryReport, period } from "@/server/intelligence/reports";

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD&format=md|json */
export const GET = route(async ({ req, user, ip }) => {
  await limit(`report:${user.id}`, 30, 600);
  const q = req.nextUrl.searchParams;
  const r = await libraryReport(period({ from: q.get("from"), to: q.get("to") }));
  await audit(user.id, "report.library", { subject: r.subject, format: q.get("format") ?? "md" }, ip);
  return download(r, q.get("format"), "dormantwallet-library");
});
