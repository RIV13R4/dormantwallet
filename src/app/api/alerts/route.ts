import { route } from "@/server/api";
import { db } from "@/server/db";
import { alertPage, alertQuery } from "@/server/services/overview";
export const GET = route(({ req }) => alertPage(alertQuery.parse(Object.fromEntries(req.nextUrl.searchParams))));
/** Marks every alert as read. */
export const POST = route(async () => { await db.alert.updateMany({ where: { readAt: null }, data: { readAt: new Date() } }); }, { access: "ADMIN" });
