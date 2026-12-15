import { z } from "zod";
import { route } from "@/server/api";
import { workerLogs } from "@/server/services/overview";
const query = z.object({ level: z.enum(["warn", "error", "fatal"]).optional(), q: z.string().max(100).optional() });
/** Last warnings and errors of the workers, newest first. */
export const GET = route(async ({ req }) => { const { level, q } = query.parse(Object.fromEntries(req.nextUrl.searchParams)); return { items: await workerLogs(level, q) }; }, { access: "ADMIN" });
