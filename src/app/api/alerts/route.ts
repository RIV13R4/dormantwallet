import { route } from "@/server/api";
import { db } from "@/server/db";
import { alerts } from "@/server/services/overview";
export const GET = route(async () => ({ items: await alerts() }));
/** Marks every alert as read. */
export const POST = route(async () => { await db.alert.updateMany({ where: { readAt: null }, data: { readAt: new Date() } }); });
