import { providerClient } from "../providers/client";
import { normalizeDogecoin } from "../domain/address-utxo";
import { DogecoinAdapter } from "../adapters/dogecoin";
import type { Chain } from "./types";

export const dogecoin: Chain = {
  normalize: normalizeDogecoin,
  build: () => new DogecoinAdapter(providerClient("dogechain"), [
    [providerClient("dogecoin-drpc"), "https://dogecoin.drpc.org"],
    [providerClient("dogecoin-tatum"), "https://dogecoin-mainnet.gateway.tatum.io"],
  ]),
};
