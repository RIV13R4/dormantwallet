import { env } from "../env";
import { ProviderClient } from "../providers/client";
import { normalizeBitcoin, normalizeEvm } from "../domain/address";
import { BitcoinAdapter } from "./bitcoin";
import { EthereumAdapter } from "./ethereum";
import type { ChainAdapter } from "./types";

let adapters: Map<string, ChainAdapter> | undefined;

function ethereum() {
  const blast: [ProviderClient, string] = [new ProviderClient("eth-blast"), "https://eth-mainnet.public.blastapi.io"];
  const own = env().ETH_RPC_URL;
  const mine: [ProviderClient, string][] = own ? [[new ProviderClient("eth-own"), own]] : [];
  return new EthereumAdapter(
    [...mine, [new ProviderClient("eth-publicnode"), "https://ethereum-rpc.publicnode.com"], blast],
    [...(env().ETH_RPC_IS_ARCHIVE ? mine : []), blast, [new ProviderClient("eth-mevblocker"), "https://rpc.mevblocker.io"]],
  );
}

function build(): Map<string, ChainAdapter> {
  const list: ChainAdapter[] = [
    new BitcoinAdapter(new ProviderClient("blockchain-info"), [
      [new ProviderClient("mempool-space"), "https://mempool.space/api"],
      [new ProviderClient("blockstream"), "https://blockstream.info/api"],
    ]),
    ethereum(),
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
