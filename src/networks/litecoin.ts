import type { NetworkInfo } from "./types";

export const litecoin: NetworkInfo = {
  key: "litecoin", name: "Litecoin", symbol: "LTC", decimals: 8, model: "UTXO", priceId: "litecoin",
  implemented: true, enabled: false, genesisAt: "2011-10-07",
  coverageNote: "One source with the full public history since 2011. Not visible: amounts held inside MWEB, the private side of Litecoin, and early miner rewards paid to a bare public key, which the explorer does not list under an address. Addresses with 150 transactions or more are read only in part, so their first use stays unknown and sometimes their last spend too. Blocks are sampled, so the index is partial; movements are noticed when wallets are rechecked, not block by block.",
  // About 576 blocks a day, many of several hundred transactions at 25 per request: a third of the allowance.
  followsBlocks: false,
  explorer: { tx: "https://litecoinspace.org/tx/", address: "https://litecoinspace.org/address/" },
  tokens: [],
  labels: {},
  sources: [
    { key: "litecoinspace", name: "Litecoin Space", purpose: "Litecoin blocks, balances and address history", minIntervalMs: 1500, dailyQuota: 30_000,
      limitations: "Full history. Undisclosed rate limits. One request per address. Does not list pay-to-public-key outputs under an address and cannot see amounts inside MWEB." },
  ],
};
