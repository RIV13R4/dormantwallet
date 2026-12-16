import { providerClient } from "../providers/client";
import { normalizeBitcoin } from "../domain/address";
import { BitcoinAdapter } from "../adapters/bitcoin";
import type { Chain } from "./types";

export const bitcoin: Chain = {
  normalize: normalizeBitcoin,
  build: () => new BitcoinAdapter(providerClient("blockchain-info"), [
    [providerClient("mempool-space"), "https://mempool.space/api"],
    [providerClient("blockstream"), "https://blockstream.info/api"],
  ]),
};
