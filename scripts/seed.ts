/** Idempotent: creates networks and providers, and refreshes their descriptions without touching your configuration. */
import { hash } from "@node-rs/argon2";
import { db } from "../src/server/db";
import { NETWORKS, SOURCES } from "../src/networks";

for (const { key, name, symbol, decimals, model, priceId, implemented, enabled, genesisAt, coverageNote } of NETWORKS) {
  const data = { name, symbol, decimals, model, priceId, implemented, coverageNote, genesisAt: genesisAt ? new Date(genesisAt) : null };
  const before = await db.blockchainNetwork.findUnique({ where: { key } });
  // A network that just got its adapter takes the default. Otherwise the choice made in Settings stays.
  await db.blockchainNetwork.upsert({ where: { key }, create: { key, ...data, enabled }, update: { ...data, ...(before && !before.implemented && { enabled }) } });
}
for (const { key, minIntervalMs, dailyQuota, ...text } of SOURCES) {
  await db.provider.upsert({ where: { key }, create: { key, minIntervalMs, dailyQuota, ...text }, update: text });
}
// Only on a new installation. The default password is public, so the interface keeps reminding until it is changed.
if (!(await db.user.count())) {
  const own = process.env.ADMIN_PASSWORD ?? "";
  if (own && own.length < 8) throw new Error("ADMIN_PASSWORD needs 8 characters or more");
  await db.user.create({ data: { username: "admin", role: "ADMIN", passwordHash: await hash(own || "Dormant#Explorer26") } });
  if (!own) await db.setting.upsert({ where: { key: "auth:published-password" }, create: { key: "auth:published-password", value: true }, update: { value: true } });
  console.log("user created: admin");
}
console.log("networks:", await db.blockchainNetwork.count(), "providers:", await db.provider.count());
await db.$disconnect();
