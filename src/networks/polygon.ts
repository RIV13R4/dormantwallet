import type { NetworkInfo } from "./types";

export const polygon: NetworkInfo = {
  key: "polygon", name: "Polygon", symbol: "POL", decimals: 18, model: "ACCOUNT", priceId: "polygon-ecosystem-token",
  implemented: false, enabled: false,
  coverageNote: "No adapter yet.",
  followsBlocks: false,
  explorer: { tx: "https://polygonscan.com/tx/", address: "https://polygonscan.com/address/" },
  tokens: [],
  labels: {},
  sources: [],
};
