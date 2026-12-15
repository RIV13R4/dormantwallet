import type { NetworkInfo } from "./types";

export const bnb: NetworkInfo = {
  key: "bnb", name: "BNB Chain", symbol: "BNB", decimals: 18, model: "ACCOUNT", priceId: "binancecoin",
  implemented: true, enabled: false, genesisAt: "2020-08-29",
  coverageNote: "Blocks are complete since 29 August 2020, so nothing here can be older than that. Dates come from account state and depend on one free archive; while it rests, wallets wait without dates. Accounts that only received internal transfers do not appear in blocks and cannot be discovered this way. Wallets that hold tokens but little BNB are not analysed. New blocks are not followed: movements are noticed when wallets are rechecked.",
  // About 200,000 blocks a day.
  followsBlocks: false,
  explorer: { tx: "https://bscscan.com/tx/", address: "https://bscscan.com/address/" },
  tokens: [
    // Symbol and decimals checked on chain, and price ids against CoinGecko's list of contracts, on 2026-12-15.
    { contract: "0x55d398326f99059ff775485246999027b3197955", symbol: "USDT", name: "Tether (Binance bridge)", decimals: 18, priceId: "binance-bridged-usdt-bnb-smart-chain" },
    { contract: "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", symbol: "USDC", name: "USD Coin (Binance bridge)", decimals: 18, priceId: "binance-bridged-usdc-bnb-smart-chain" },
    { contract: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", symbol: "WBNB", name: "Wrapped BNB", decimals: 18, priceId: "wbnb" },
    { contract: "0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", symbol: "BTCB", name: "Binance Bitcoin", decimals: 18, priceId: "binance-bitcoin" },
    { contract: "0x2170ed0880ac9a755fd29b2688956bd959f933f8", symbol: "ETH", name: "Ether (Binance bridge)", decimals: 18, priceId: "binance-peg-weth" },
    { contract: "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", symbol: "DAI", name: "Dai (Binance bridge)", decimals: 18, priceId: "binance-peg-dai" },
    { contract: "0xe9e7cea3dedca5984780bafc599bd69add087d56", symbol: "BUSD", name: "BUSD (Binance bridge)", decimals: 18, priceId: "binance-peg-busd" },
    { contract: "0xc5f0f7b66764f6ec8c8dff7ba683102295e16409", symbol: "FDUSD", name: "First Digital USD", decimals: 18, priceId: "first-digital-usd" },
    { contract: "0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82", symbol: "CAKE", name: "PancakeSwap", decimals: 18, priceId: "pancakeswap-token" },
  ],
  labels: {
    "0x0000000000000000000000000000000000000000": "Null address",
    "0x000000000000000000000000000000000000dead": "Burn address",
  },
  sources: [
    { key: "bnb-publicnode", name: "PublicNode BNB Chain", purpose: "BNB Chain blocks and present balances", minIntervalMs: 2000, dailyQuota: 40_000,
      limitations: "No past state." },
    { key: "bnb-blast", name: "Blast BNB Chain", purpose: "BNB Chain account history (archive). Backup for blocks and balances", minIntervalMs: 1000, dailyQuota: 40_000,
      limitations: "The only free archive found for this network. Public endpoint without guarantees: it may change or disappear, and new dates would stop." },
    { key: "bnb-drpc", name: "dRPC BNB Chain", purpose: "Backup for blocks and balances, and for history if it accepts", minIntervalMs: 1500, dailyQuota: 8_000,
      limitations: "At most 3 calls in each request. It usually refuses past state." },
  ],
};
