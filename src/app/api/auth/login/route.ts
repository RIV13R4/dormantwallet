import { z } from "zod";
import { ApiError, audit, limit, route } from "@/server/api";
import { checkPassword, openSession } from "@/server/auth";
import { db } from "@/server/db";

const body = z.object({ username: z.string().min(1).max(60), password: z.string().min(1).max(200) });
export const POST = route(async ({ req, ip }) => {
  const { username, password } = body.parse(await req.json());
  await limit(`login:${ip}`, 10, 600);
  await limit(`login-user:${username.toLowerCase()}`, 20, 600);
  const user = await checkPassword(username, password);
  if (!user) {
    await audit(null, "login.failed", { username }, ip);
    throw new ApiError(401, "BAD_LOGIN", "Wrong user or password.");
  }
  await openSession(user.id);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, "login", undefined, ip);
}, { access: "PUBLIC" });
