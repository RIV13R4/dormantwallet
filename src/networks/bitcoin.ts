import type { NetworkInfo } from "./types";

export const bitcoin: NetworkInfo = {
  key: "bitcoin", name: "Bitcoin", symbol: "BTC", decimals: 8, model: "UTXO", priceId: "bitcoin",
  implemented: true, enabled: true, genesisAt: "2009-01-03",
  coverageNote: "Sources hold the full history since 2009. Blocks are sampled first and filled in later, so the index is partial until coverage reaches 100%.",
  followsBlocks: true,
  explorer: { tx: "https://mempool.space/tx/", address: "https://mempool.space/address/" },
  tokens: [],
  labels: {
    "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa": "Genesis block address",
    "1BitcoinEaterAddressDontSendf59kuE": "Burn address",
    "1111111111111111111114oLvT2": "Burn address",
    "1CounterpartyXXXXXXXXXXXXXXXUWLpVr": "Burn address (Counterparty)",
  },
  sources: [
    { key: "blockchain-info", name: "Blockchain.com Explorer", purpose: "Bitcoin batch balances and large blocks", minIntervalMs: 3000, dailyQuota: 40_000,
      limitations: "Full history since 2009. No key. Asks for low request rates and may pause us. Early pay-to-public-key coins are merged into the matching 1... address, unlike other explorers." },
    { key: "mempool-space", name: "mempool.space", purpose: "Bitcoin address history and small blocks", minIntervalMs: 1400, dailyQuota: 60_000,
      limitations: "Full history. Undisclosed rate limits. Does not list pay-to-public-key outputs under an address." },
    { key: "blockstream", name: "Blockstream Explorer", purpose: "Bitcoin address history and small blocks (second source)", minIntervalMs: 5500, dailyQuota: 15_000,
      limitations: "Full history. Without a key it allows 700 requests an hour and 500,000 a month. Does not list pay-to-public-key outputs under an address." },
  ],
};
