import type { NetworkInfo } from "./types";

export const dogecoin: NetworkInfo = {
  key: "dogecoin", name: "Dogecoin", symbol: "DOGE", decimals: 8, model: "UTXO", priceId: "dogecoin",
  implemented: false, enabled: false,
  coverageNote: "No adapter yet.",
  followsBlocks: true,
  explorer: { tx: "https://blockchair.com/dogecoin/tx/", address: "https://blockchair.com/dogecoin/address/" },
  tokens: [],
  labels: {},
  sources: [],
};
