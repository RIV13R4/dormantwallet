import { audit, route } from "@/server/api";
import { queue } from "@/server/queues";
import { redis } from "@/server/redis";
import { getSettings, saveSettings, settingsSchema } from "@/server/settings";
export const GET = route(() => getSettings());
export const PUT = route(async ({ req, user, ip }) => {
  const s = await saveSettings(settingsSchema.parse(await req.json()));
  await redis().del("dw:cache:dashboard");
  await queue("dormancy").add("settings", {});
  await audit(user.id, "settings.update", s, ip);
  return s;
}, { access: "ADMIN" });
