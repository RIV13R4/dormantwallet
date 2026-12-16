import { bitcoin } from "./bitcoin";
import { bnb } from "./bnb";
import { dogecoin } from "./dogecoin";
import { ethereum } from "./ethereum";
import { litecoin } from "./litecoin";
import { polygon } from "./polygon";
import { solana } from "./solana";
import { tron } from "./tron";
import { INTELLIGENCE_PROVIDERS } from "../server/intelligence/sources";
import type { NetworkInfo, SourceInfo } from "./types";

export const NETWORKS: NetworkInfo[] = [bitcoin, ethereum, litecoin, dogecoin, solana, bnb, polygon, tron];
export const networkInfo = (key: string) => NETWORKS.find((n) => n.key === key);

const GENERAL: SourceInfo[] = [
  { key: "coingecko", name: "CoinGecko", purpose: "EUR and USD prices of coins and tokens", minIntervalMs: 5000, dailyQuota: 1_000,
    limitations: "Current prices only. Public tier." },
  { key: "ofac-list", name: "OFAC address list", purpose: "Wallet Tracer: addresses on the sanctions list of the United States", minIntervalMs: 2000, dailyQuota: 200,
    limitations: "Copy made from the official file by the open source project 0xB10C/ofac-sanctioned-digital-currency-addresses. An address that is not on it is not cleared by that." },
  { key: "blockscout-tags", name: "Blockscout public tags", purpose: "Wallet Tracer: public names of Ethereum addresses", minIntervalMs: 2000, dailyQuota: 2_000,
    limitations: "Tags collected by Blockscout from several projects. They can be wrong or out of date." },
];
/** Intervals are deliberately gentle: these are free public services. */
export const SOURCES: SourceInfo[] = [...NETWORKS.flatMap((n) => n.sources), ...GENERAL, ...INTELLIGENCE_PROVIDERS];
