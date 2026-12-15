/** Idempotent: creates networks and providers, and refreshes their descriptions without touching your configuration. */
import { db } from "../src/server/db";
import { NETWORKS, PROVIDERS } from "../src/server/providers/catalog";

for (const n of NETWORKS) {
  const { key, genesisAt, enabled, ...rest } = n;
  const data = { ...rest, implemented: n.implemented ?? false, genesisAt: genesisAt ? new Date(genesisAt) : null };
  await db.blockchainNetwork.upsert({ where: { key }, create: { key, ...data, enabled: enabled ?? false }, update: data });
}
for (const { key, minIntervalMs, dailyQuota, ...text } of PROVIDERS) {
  await db.provider.upsert({ where: { key }, create: { key, minIntervalMs, dailyQuota, ...text }, update: text });
}
console.log("networks:", await db.blockchainNetwork.count(), "providers:", await db.provider.count());
await db.$disconnect();
