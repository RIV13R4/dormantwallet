import { providerClient } from "../providers/client";
import { normalizeTron } from "../domain/address-tron";
import { TronAdapter } from "../adapters/tron";
import type { Chain } from "./types";

export const tron: Chain = {
  normalize: normalizeTron,
  build: () => {
    const grid = providerClient("trongrid");
    return new TronAdapter([[providerClient("tron-publicnode"), "https://tron-rpc.publicnode.com"], [grid, "https://api.trongrid.io"]], [grid, "https://api.trongrid.io"]);
  },
};
