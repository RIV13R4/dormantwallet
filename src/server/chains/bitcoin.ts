import { ProviderClient } from "../providers/client";
import { normalizeBitcoin } from "../domain/address";
import { BitcoinAdapter } from "../adapters/bitcoin";
import type { Chain } from "./types";

export const bitcoin: Chain = {
  normalize: normalizeBitcoin,
  build: () => new BitcoinAdapter(new ProviderClient("blockchain-info"), [
    [new ProviderClient("mempool-space"), "https://mempool.space/api"],
    [new ProviderClient("blockstream"), "https://blockstream.info/api"],
  ]),
};
