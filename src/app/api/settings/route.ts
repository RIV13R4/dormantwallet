import { z } from "zod";
import { audit, route } from "@/server/api";
import { queue } from "@/server/queues";
import { redis } from "@/server/redis";
import { getSettings, saveSettings, settingsSchema } from "@/server/settings";
export const GET = route(() => getSettings());
/** Each form sends only its own part. What is missing keeps its value instead of going back to the default. */
export const PUT = route(async ({ req, user, ip }) => {
  const change = z.record(z.string(), z.unknown()).parse(await req.json());
  const s = await saveSettings(settingsSchema.parse({ ...(await getSettings()), ...change }));
  await redis().del("dw:cache:dashboard");
  if ("thresholds" in change) await queue("dormancy").add("settings", {});
  await audit(user.id, "settings.update", Object.fromEntries(Object.keys(change).filter((k) => k in s).map((k) => [k, s[k as keyof typeof s]])), ip);
  return s;
}, { access: "ADMIN" });
