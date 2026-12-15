import { ProviderClient } from "../providers/client";
import { normalizeTron } from "../domain/address-tron";
import { TronAdapter } from "../adapters/tron";
import type { Chain } from "./types";

export const tron: Chain = {
  normalize: normalizeTron,
  build: () => {
    const grid = new ProviderClient("trongrid");
    return new TronAdapter([[new ProviderClient("tron-publicnode"), "https://tron-rpc.publicnode.com"], [grid, "https://api.trongrid.io"]], [grid, "https://api.trongrid.io"]);
  },
};
