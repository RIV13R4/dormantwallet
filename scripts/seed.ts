/** Idempotent: creates networks and providers, and refreshes their descriptions without touching your configuration. */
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
console.log("networks:", await db.blockchainNetwork.count(), "providers:", await db.provider.count());
await db.$disconnect();
