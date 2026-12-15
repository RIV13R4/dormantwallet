import { route } from "@/server/api";
import { db } from "@/server/db";
export const GET = route(async () => ({ module: "planned", phase: 5, items: await db.securityIncident.findMany({ take: 100, orderBy: { publishedAt: "desc" } }) }));
