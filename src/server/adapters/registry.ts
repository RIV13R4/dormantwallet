import { env } from "../env";
import { ProviderClient } from "../providers/client";
import { normalizeBitcoin, normalizeEvm } from "../domain/address";
import { BitcoinAdapter } from "./bitcoin";
import { EthereumAdapter } from "./ethereum";
import type { ChainAdapter } from "./types";

let adapters: Map<string, ChainAdapter> | undefined;

function build(): Map<string, ChainAdapter> {
  const list: ChainAdapter[] = [
    new BitcoinAdapter(new ProviderClient("blockchain-info"), [
      [new ProviderClient("mempool-space"), "https://mempool.space/api"],
      [new ProviderClient("blockstream"), "https://blockstream.info/api"],
    ]),
    new EthereumAdapter(
      { client: new ProviderClient("eth-rpc"), url: env().ETH_RPC_URL ?? "https://ethereum-rpc.publicnode.com" },
      { client: new ProviderClient("eth-archive"), url: env().ETH_ARCHIVE_RPC_URL ?? "https://rpc.mevblocker.io" },
      { client: new ProviderClient("blockscout"), url: "https://eth.blockscout.com" },
    ),
  ];
  return new Map(list.map((a) => [a.key, a]));
}

/** Worker side only: creating adapters creates the rate-limited provider clients. */
export function adapterFor(network: string): ChainAdapter {
  const a = (adapters ??= build()).get(network);
  if (!a) throw new Error(`No adapter for ${network}`);
  return a;
}

/** Address validation for the API process, which never talks to providers. */
export const NORMALIZERS: Record<string, (a: string) => string | null> = { bitcoin: normalizeBitcoin, ethereum: normalizeEvm };
