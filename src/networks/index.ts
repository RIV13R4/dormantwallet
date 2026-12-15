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
];
/** Intervals are deliberately gentle: these are free public services. */
export const SOURCES: SourceInfo[] = [...NETWORKS.flatMap((n) => n.sources), ...GENERAL, ...INTELLIGENCE_PROVIDERS];
