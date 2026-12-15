import { route } from "@/server/api";
import { closeSession } from "@/server/auth";
export const POST = route(async () => { await closeSession(); }, { access: "PUBLIC" });
