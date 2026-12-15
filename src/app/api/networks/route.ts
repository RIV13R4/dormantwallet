import { route } from "@/server/api";
import { coverage, networks } from "@/server/services/overview";
export const GET = route(async () => ({ items: await networks(), coverage: await coverage() }));
