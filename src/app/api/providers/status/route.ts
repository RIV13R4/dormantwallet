import { route } from "@/server/api";
import { providers } from "@/server/services/overview";
export const GET = route(async () => ({ items: await providers() }));
