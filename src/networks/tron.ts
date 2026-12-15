import type { NetworkInfo } from "./types";

export const tron: NetworkInfo = {
  key: "tron", name: "TRON", symbol: "TRX", decimals: 6, model: "ACCOUNT", priceId: "tron",
  implemented: false, enabled: false,
  coverageNote: "No adapter yet.",
  followsBlocks: false,
  explorer: { tx: "https://tronscan.org/#/tx/", address: "https://tronscan.org/#/address/" },
  tokens: [],
  labels: {},
  sources: [],
};
