import { bitcoin } from "../chains/bitcoin";
import { bnb } from "../chains/bnb";
import { dogecoin } from "../chains/dogecoin";
import { ethereum } from "../chains/ethereum";
import { litecoin } from "../chains/litecoin";
import { polygon } from "../chains/polygon";
import { solana } from "../chains/solana";
import { tron } from "../chains/tron";
import type { Chain } from "../chains/types";
import type { ChainAdapter } from "./types";

const CHAINS: Record<string, Chain> = { bitcoin, ethereum, litecoin, dogecoin, solana, bnb, polygon, tron };
const built = new Map<string, ChainAdapter>();

/** Worker side only: creating adapters creates the rate-limited provider clients. */
export function adapterFor(network: string): ChainAdapter {
  const chain = CHAINS[network];
  if (!chain) throw new Error(`No adapter for ${network}`);
  if (!built.has(network)) built.set(network, chain.build());
  return built.get(network)!;
}

/** Address validation, also for the API process, which never talks to providers. */
export const normalizeAddress = (network: string, address: string) => CHAINS[network]?.normalize(address) ?? null;
