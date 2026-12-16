/** Creates a user or changes the password. Usage: DW_PASSWORD=... tsx scripts/set-user.ts <username> [ADMIN|VIEWER] */
import { hash } from "@node-rs/argon2";
import { db } from "../src/server/db";

const [username, role = "ADMIN"] = process.argv.slice(2);
const password = process.env.DW_PASSWORD ?? "";
if (!username || !["ADMIN", "VIEWER"].includes(role) || password.length < 8) {
  console.error("Usage: DW_PASSWORD=<8+ characters> tsx scripts/set-user.ts <username> [ADMIN|VIEWER]");
  process.exit(1);
}
const data = { passwordHash: await hash(password), role: role as "ADMIN" | "VIEWER" };
const user = await db.user.upsert({ where: { username }, create: { username, ...data }, update: data });
await db.session.deleteMany({ where: { userId: user.id } });
if (username === "admin") await db.setting.deleteMany({ where: { key: "auth:published-password" } });
console.log("saved:", username, role);
await db.$disconnect();
