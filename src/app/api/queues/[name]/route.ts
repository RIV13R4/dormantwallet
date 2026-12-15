import { z } from "zod";
import { audit, route } from "@/server/api";
import { manageQueue, QUEUE_ACTIONS, WORKER_NAMES } from "@/server/queues";
const body = z.object({ action: z.enum(QUEUE_ACTIONS) });
export const PATCH = route(async ({ req, params, user, ip }) => {
  const name = z.enum(WORKER_NAMES as [(typeof WORKER_NAMES)[number]]).parse(params.name);
  const { action } = body.parse(await req.json());
  const result = await manageQueue(name, action);
  await audit(user.id, `queue.${action}`, { queue: name, ...result }, ip);
  return result ?? null;
}, { access: "ADMIN" });
