import type { NetworkInfo } from "./types";

export const solana: NetworkInfo = {
  key: "solana", name: "Solana", symbol: "SOL", decimals: 9, model: "ACCOUNT", priceId: "solana",
  // Date of block 0, read from the chain.
  implemented: true, enabled: false, genesisAt: "2020-03-16",
  coverageNote: "One public source serves blocks and transactions since 2020. Only a sample of the blocks is read, so many wallets are not discovered. Staked SOL is not counted: it sits in separate stake accounts. "
    + "Accounts owned by programs, token accounts and multisig vaults are not wallets here. Tokens received without naming the wallet in the transaction do not count as activity. Blocks before October 2020 carry no time: "
    + "their activity is dated 7 October 2020, up to about seven months late. Wallets with many recent transactions are read only in part, and then the unknown dates are left empty. "
    + "Wallets holding more than 9 million SOL are left without a balance, because the source's numbers cannot be read exactly at that size.",
  followsBlocks: false,
  explorer: { tx: "https://solscan.io/tx/", address: "https://solscan.io/address/" },
  tokens: [
    // Mint and CoinGecko id matched against the CoinGecko list, decimals read on chain, on 2026-12-15.
    { contract: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", name: "USD Coin", decimals: 6, priceId: "usd-coin" },
    { contract: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", symbol: "USDT", name: "Tether", decimals: 6, priceId: "tether" },
    { contract: "So11111111111111111111111111111111111111112", symbol: "WSOL", name: "Wrapped SOL", decimals: 9, priceId: "wrapped-solana" },
  ],
  labels: {
    // Declared in the Solana SDK as the address for burning SOL.
    "1nc1nerator11111111111111111111111111111111": "Burn address (incinerator)",
  },
  sources: [
    // Its own headers on 2026-12-15 allowed 6 getBlock and 10 history requests per window, below the documented 40 per 10 seconds.
    { key: "sol-mainnet-beta", name: "Solana public RPC", purpose: "Solana blocks, balances, tokens and account history", minIntervalMs: 4000, dailyQuota: 15_000,
      limitations: "Shared public endpoint, not meant for production and without guarantees: it may slow down, refuse or change. Blocks weigh 1 to 5 MB. Slots before October 2020 have no time. Some of its servers fail or miss old transactions now and then, so those are asked again. A wallet takes about 5 to 20 requests." },
  ],
};
