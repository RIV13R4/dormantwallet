import { ProviderClient } from "../providers/client";
import { normalizeDogecoin } from "../domain/address-utxo";
import { DogecoinAdapter } from "../adapters/dogecoin";
import type { Chain } from "./types";

export const dogecoin: Chain = {
  normalize: normalizeDogecoin,
  build: () => new DogecoinAdapter(new ProviderClient("dogechain"), [
    [new ProviderClient("dogecoin-drpc"), "https://dogecoin.drpc.org"],
    [new ProviderClient("dogecoin-tatum"), "https://dogecoin-mainnet.gateway.tatum.io"],
  ]),
};
