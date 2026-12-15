import { audit, limit, route } from "@/server/api";
import { queue } from "@/server/queues";

/** Both libraries. The sources are public services with quotas, so a person can only ask now and then. */
export const POST = route(async ({ user, ip }) => {
  await limit("intelligence-sync", 2, 3600);
  await Promise.all([queue("vulnerability").add("manual", {}), queue("exposure").add("manual", {})]);
  await audit(user.id, "intelligence.sync", undefined, ip);
}, { access: "ADMIN" });
