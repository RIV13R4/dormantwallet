import { route } from "@/server/api";
import { queues } from "@/server/services/overview";
export const GET = route(async () => ({ items: await queues() }), { access: "ADMIN" });
