import { ProviderClient } from "../providers/client";
import { normalizeLitecoin } from "../domain/address-utxo";
import { LitecoinAdapter } from "../adapters/litecoin";
import type { Chain } from "./types";

export const litecoin: Chain = {
  normalize: normalizeLitecoin,
  build: () => new LitecoinAdapter(new ProviderClient("litecoinspace")),
};
