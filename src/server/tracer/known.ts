import { db } from "../db";
import { networkInfo } from "../../networks";
import { normalizeAddress } from "../adapters/registry";
import { providerClient, ProviderRejected, ProviderUnavailable, type HttpClient } from "../providers/client";
import type { Known, KnownKind } from "./types";

const LISTS: Record<string, string[]> = { bitcoin: ["XBT"], ethereum: ["ETH", "USDT", "USDC", "ARB", "BSC", "ETC"], litecoin: ["LTC"], tron: ["TRX", "USDT"], solana: ["SOL", "USDC"] };
const OFAC_URL = "https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_";
const DAY = 86_400_000;
type Net = { id: number; key: string };
export type ListState = { at: string; count: number };
const settingKey = (net: Net) => `tracer:ofac:${net.key}`;
export const ofacState = async (net: Net) => ((await db.setting.findUnique({ where: { key: settingKey(net) } }))?.value as ListState | undefined) ?? null;

/** Copy of the addresses that the United States Treasury publishes in its sanctions list, refreshed once a day when the tracer is used. */
export async function syncOfac(net: Net, client: HttpClient = providerClient("ofac-list")) {
  const last = await ofacState(net);
  if (last && Date.now() - Date.parse(last.at) < DAY) return;
  const all = new Set<string>();
  for (const coin of LISTS[net.key] ?? []) {
    const list = await client.get<string[]>(`${OFAC_URL}${coin}.json`);
    if (!Array.isArray(list)) throw new Error("The sanctions list has an unexpected format");
    // A coin that lives in several networks has addresses of all of them in one list.
    for (const a of list) { const n = normalizeAddress(net.key, String(a)); if (n) all.add(n); }
  }
  const value: ListState = { at: new Date().toISOString(), count: all.size };
  await db.$transaction([
    db.knownAddress.deleteMany({ where: { networkId: net.id, source: "OFAC" } }),
    db.knownAddress.createMany({ data: [...all].map((address) => ({ networkId: net.id, address, source: "OFAC", name: "On the OFAC sanctions list", kind: "SANCTIONED" })) }),
    db.setting.upsert({ where: { key: settingKey(net) }, create: { key: settingKey(net), value }, update: { value } }),
  ]);
}

type Tag = { slug: string; name: string; tagType: string; ordinal: number };
type Tags = { addresses?: Record<string, { tags: Tag[] }> };
const KINDS: [RegExp, KnownKind][] = [[/^(exchange|cex)$/, "EXCHANGE"], [/^(mixer|tornado-cash)$/, "MIXER"], [/^bridge$/, "BRIDGE"]];
/** Only addresses with a name of their own. The generic tags alone are often wrong: the null address is tagged as a user of several wallets. */
export function readTags(r: Tags): { address: string; name: string; kind: KnownKind }[] {
  return Object.entries(r.addresses ?? {}).flatMap(([address, { tags }]) => {
    const name = tags.filter((t) => t.tagType === "name").sort((a, b) => b.ordinal - a.ordinal)[0]?.name;
    if (!name) return [];
    const kind = KINDS.find(([re]) => tags.some((t) => re.test(t.slug)))?.[1] ?? "NAMED";
    return [{ address: address.toLowerCase(), name: name.slice(0, 80), kind }];
  });
}

/** Public name tags of Ethereum addresses. An address without one is asked again after a month. */
export async function syncNames(net: Net, addresses: string[], client: HttpClient = providerClient("blockscout-tags")) {
  if (net.key !== "ethereum" || !addresses.length) return;
  const known = await db.knownAddress.findMany({ where: { networkId: net.id, source: "BLOCKSCOUT", address: { in: addresses }, at: { gt: new Date(Date.now() - 30 * DAY) } }, select: { address: true } });
  const have = new Set(known.map((k) => k.address));
  const ask = addresses.filter((a) => !have.has(a)).slice(0, 120);
  for (let i = 0; i < ask.length; i += 30) {
    const part = ask.slice(i, i + 30);
    const tags = new Map(readTags(await client.get<Tags>(`https://metadata.services.blockscout.com/api/v1/metadata?addresses=${part.join(",")}&chainId=1&tagsLimit=20`)).map((t) => [t.address, t]));
    await db.knownAddress.deleteMany({ where: { networkId: net.id, source: "BLOCKSCOUT", address: { in: part } } });
    await db.knownAddress.createMany({ skipDuplicates: true, data: part.map((address) => ({ networkId: net.id, address, source: "BLOCKSCOUT", name: tags.get(address)?.name ?? "", kind: tags.get(address)?.kind ?? "NAMED" })) });
  }
}

/** A missing name never stops an investigation. */
export const optional = (e: unknown) => { if (!(e instanceof ProviderUnavailable || e instanceof ProviderRejected)) throw e; };

export async function knownFor(net: Net, addresses: string[]): Promise<Map<string, Known>> {
  const rows = await db.knownAddress.findMany({ where: { networkId: net.id, address: { in: addresses }, name: { not: "" } } });
  const out = new Map<string, Known>();
  for (const r of rows.sort((a, b) => Number(a.source === "OFAC") - Number(b.source === "OFAC"))) {
    const name = r.source === "OFAC" && out.has(r.address) ? `${out.get(r.address)!.name} (OFAC sanctions list)` : r.name;
    out.set(r.address, { name, kind: r.kind as KnownKind, source: r.source === "OFAC" ? "OFAC sanctions list" : "Blockscout public tags" });
  }
  const labels = networkInfo(net.key)?.labels ?? {};
  for (const a of addresses) if (labels[a] && out.get(a)?.kind !== "SANCTIONED") out.set(a, { name: labels[a], kind: "NAMED", source: "Network documentation" });
  return out;
}
