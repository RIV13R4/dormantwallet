import type { NetworkInfo } from "./types";

export const solana: NetworkInfo = {
  key: "solana", name: "Solana", symbol: "SOL", decimals: 9, model: "ACCOUNT", priceId: "solana",
  implemented: false, enabled: false,
  coverageNote: "No adapter yet.",
  followsBlocks: false,
  explorer: { tx: "https://solscan.io/tx/", address: "https://solscan.io/address/" },
  tokens: [],
  labels: {},
  sources: [],
};
