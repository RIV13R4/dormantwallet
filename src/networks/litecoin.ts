import type { NetworkInfo } from "./types";

export const litecoin: NetworkInfo = {
  key: "litecoin", name: "Litecoin", symbol: "LTC", decimals: 8, model: "UTXO", priceId: "litecoin",
  implemented: false, enabled: false,
  coverageNote: "No adapter yet.",
  followsBlocks: true,
  explorer: { tx: "https://litecoinspace.org/tx/", address: "https://litecoinspace.org/address/" },
  tokens: [],
  labels: {},
  sources: [],
};
