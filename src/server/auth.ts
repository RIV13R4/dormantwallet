import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import type { User } from "@prisma/client";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "./db";
import { env } from "./env";

export const COOKIE = "dw_session";
const DAYS = 14;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Only the hash of the token is stored: reading the database does not give a usable session. */
export async function openSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DAYS * 86_400_000);
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.session.create({ data: { tokenHash: digest(token), userId, expiresAt } });
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: env().APP_ORIGIN.startsWith("https:"), sameSite: "strict", path: "/", expires: expiresAt });
}

export async function closeSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: digest(token) } });
  jar.delete(COOKIE);
}

export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await db.session.findUnique({ where: { tokenHash: digest(token) }, include: { user: true } });
  return s && s.expiresAt > new Date() ? s.user : null;
});

let decoy: Promise<string> | undefined;
/** Takes the same time whether or not the user exists. */
export async function checkPassword(username: string, password: string) {
  const user = await db.user.findUnique({ where: { username } });
  const ok = await verify(user?.passwordHash ?? (await (decoy ??= hash(randomBytes(16).toString("hex")))), password);
  return ok && user ? user : null;
}
