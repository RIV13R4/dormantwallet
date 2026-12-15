import { route } from "@/server/api";
import { dashboard } from "@/server/services/overview";
export const GET = route(() => dashboard());
