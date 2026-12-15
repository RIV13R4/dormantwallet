import type { NetworkInfo } from "./types";

export const polygon: NetworkInfo = {
  key: "polygon", name: "Polygon", symbol: "POL", decimals: 18, model: "ACCOUNT", priceId: "polygon-ecosystem-token",
  implemented: true, enabled: false, genesisAt: "2020-05-30",
  coverageNote: "Blocks are complete since 30 May 2020, so nothing here can be older than that. The coin was called MATIC before POL; balances are the same account balance. Dates come from account state on two free archives. Accounts that only received internal transfers or deposits from Ethereum do not appear in blocks and cannot be discovered this way. Wallets that hold tokens but little POL are not analysed. New blocks are not followed: movements are noticed when wallets are rechecked.",
  // About 57,000 blocks a day.
  followsBlocks: false,
  explorer: { tx: "https://polygonscan.com/tx/", address: "https://polygonscan.com/address/" },
  tokens: [
    // Symbol and decimals checked on chain, and price ids against CoinGecko's list of contracts, on 2026-12-15.
    { contract: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", symbol: "USDT0", name: "Tether (USDT0)", decimals: 6, priceId: "usdt0" },
    { contract: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", symbol: "USDC", name: "USD Coin", decimals: 6, priceId: "usd-coin" },
    { contract: "0x2791bca1f2de4661ed88a30c99a7a9449aa84174", symbol: "USDC.e", name: "USD Coin (Polygon bridge)", decimals: 6, priceId: "bridged-usdc-polygon-pos-bridge" },
    { contract: "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", symbol: "DAI", name: "Dai (Polygon bridge)", decimals: 18, priceId: "polygon-pos-bridged-dai-polygon-pos" },
    { contract: "0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270", symbol: "WPOL", name: "Wrapped POL", decimals: 18, priceId: "wmatic" },
    { contract: "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619", symbol: "WETH", name: "Ether (Polygon bridge)", decimals: 18, priceId: "polygon-pos-bridged-weth-polygon-pos" },
    { contract: "0x1bfd67037b42cf73acf2047067bd4f2c47d9bfd6", symbol: "WBTC", name: "Wrapped Bitcoin (Polygon bridge)", decimals: 8, priceId: "polygon-bridged-wbtc-polygon-pos" },
    { contract: "0x53e0bca35ec356bd5dddfebbd1fc0fd03fabad39", symbol: "LINK", name: "Chainlink", decimals: 18, priceId: "chainlink" },
    { contract: "0xd6df932a45c0f255f85145f286ea0b292b21c90b", symbol: "AAVE", name: "Aave", decimals: 18, priceId: "aave" },
  ],
  labels: {
    "0x0000000000000000000000000000000000000000": "Null address",
    "0x000000000000000000000000000000000000dead": "Burn address",
  },
  sources: [
    { key: "polygon-publicnode", name: "PublicNode Polygon", purpose: "Polygon blocks and present balances", minIntervalMs: 2000, dailyQuota: 40_000,
      limitations: "No past state." },
    { key: "polygon-tenderly", name: "Tenderly Polygon", purpose: "Polygon account history (archive). Backup for blocks and balances", minIntervalMs: 1500, dailyQuota: 40_000,
      limitations: "Full archive state. 20 calls a second and 1 GB a day for each IP address, all its networks together, so it gets 8 calls in each request." },
    { key: "polygon-drpc", name: "dRPC Polygon", purpose: "Polygon account history (archive), shared with Tenderly. Backup for blocks and balances", minIntervalMs: 2000, dailyQuota: 8_000,
      limitations: "Archive state. Allowance of 50 million units in 30 days, and at most 10 calls in each request." },
  ],
};
