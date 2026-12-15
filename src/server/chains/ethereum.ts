import { env } from "../env";
import { ProviderClient } from "../providers/client";
import { normalizeEvm } from "../domain/address";
import { EthereumAdapter } from "../adapters/ethereum";
import type { Chain } from "./types";

function build() {
  const blast: [ProviderClient, string] = [new ProviderClient("eth-blast"), "https://eth-mainnet.public.blastapi.io"];
  const own = env().ETH_RPC_URL;
  const mine: [ProviderClient, string][] = own ? [[new ProviderClient("eth-own"), own]] : [];
  return new EthereumAdapter(
    [...mine, [new ProviderClient("eth-publicnode"), "https://ethereum-rpc.publicnode.com"], blast],
    [...(env().ETH_RPC_IS_ARCHIVE ? mine : []), blast, [new ProviderClient("eth-mevblocker"), "https://rpc.mevblocker.io"]],
  );
}

export const ethereum: Chain = { normalize: normalizeEvm, build };
