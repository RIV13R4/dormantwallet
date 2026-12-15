import { route } from "@/server/api";
import { databaseDetail, workerProcess, workers } from "@/server/services/overview";
export const GET = route(async () => ({ workersAlive: (await workers()).alive, process: await workerProcess(), database: await databaseDetail() }), { access: "ADMIN" });
