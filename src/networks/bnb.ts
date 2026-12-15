import type { NetworkInfo } from "./types";

export const bnb: NetworkInfo = {
  key: "bnb", name: "BNB Chain", symbol: "BNB", decimals: 18, model: "ACCOUNT", priceId: "binancecoin",
  implemented: false, enabled: false,
  coverageNote: "No adapter yet.",
  followsBlocks: false,
  explorer: { tx: "https://bscscan.com/tx/", address: "https://bscscan.com/address/" },
  tokens: [],
  labels: {},
  sources: [],
};
