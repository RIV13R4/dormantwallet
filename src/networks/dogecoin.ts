import type { NetworkInfo } from "./types";

export const dogecoin: NetworkInfo = {
  key: "dogecoin", name: "Dogecoin", symbol: "DOGE", decimals: 8, model: "UTXO", priceId: "dogecoin",
  implemented: true, enabled: false, genesisAt: "2013-12-06",
  coverageNote: "Balances and dates come from one explorer with the full history since 2013. Blocks show who received, not who spent, so addresses are found when they receive. An address whose last spend is buried under more than 120 later transactions keeps that date unknown. Blocks are sampled, so the index is partial; movements are noticed when wallets are rechecked, not block by block.",
  // Block data does not name the spenders, and spending is the movement that matters.
  followsBlocks: false,
  explorer: { tx: "https://dogechain.com/tx/", address: "https://dogechain.com/address/" },
  tokens: [],
  // Read from block 0. Dogechain leaves the 88 DOGE paid there out of its balance; BlockCypher counts them.
  labels: { DQmCZQo3thCvTxkyAhPHfY7DVLqFtJ2ji6: "Genesis block address" },
  sources: [
    { key: "dogechain", name: "Dogechain", purpose: "Dogecoin balances and address history", minIntervalMs: 1500, dailyQuota: 40_000,
      limitations: "Full history since 2013, 10 transactions per page. No key. Documented limit: 120 requests a minute. Counts coins paid to a public key under its address. Using it means accepting its terms of service (dogechain.com/terms)." },
    { key: "dogecoin-drpc", name: "dRPC (Dogecoin)", purpose: "Dogecoin blocks", minIntervalMs: 2500, dailyQuota: 10_000,
      limitations: "Public node. Names the addresses that receive in a block, not the ones that spend." },
    { key: "dogecoin-tatum", name: "Tatum (Dogecoin)", purpose: "Dogecoin blocks when dRPC is resting", minIntervalMs: 5000, dailyQuota: 100,
      limitations: "Public node, reserve only: without a key it allows 10,000 credits a month. Names the addresses that receive in a block, not the ones that spend." },
  ],
};
