import type { NetworkInfo } from "./types";

export const tron: NetworkInfo = {
  key: "tron", name: "TRON", symbol: "TRX", decimals: 6, model: "ACCOUNT", priceId: "tron",
  // Time of block 1, read from the chain on 2026-12-15.
  implemented: true, enabled: false, genesisAt: "2018-06-25",
  coverageNote: "Blocks are readable since June 2018. The balance is liquid TRX only: staked TRX is mentioned in the notes of the wallet. Voting, staking, claiming or sending tokens counts as the owner acting, like a spend. Addresses that only received TRX from inside a contract call, or that only hold tokens, do not appear in the blocks we read. One index serves the histories, so nothing independent confirms its receipts; the last action of the owner is also compared with the state of the account.",
  // 28,800 blocks a day are more than the whole free allowance.
  followsBlocks: false,
  explorer: { tx: "https://tronscan.org/transaction/", address: "https://tronscan.org/address/" },
  tokens: [
    // Symbol and decimals checked on chain, and contract against CoinGecko, on 2026-12-15.
    { contract: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", symbol: "USDT", name: "Tether", decimals: 6, priceId: "tether" },
    { contract: "TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8", symbol: "USDC", name: "Circle Bridged USDC", decimals: 6, priceId: "circle-bridged-usdc-tron" },
    { contract: "TXDk8mbtRbXeYuMNS83CfKPaYYT8XWv9Hz", symbol: "USDD", name: "USDD", decimals: 18, priceId: "usdd" },
    { contract: "TUpMhErZL2fhh4sVNULAbNKLokS4GjC1F4", symbol: "TUSD", name: "TrueUSD", decimals: 18, priceId: "true-usd" },
    { contract: "TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR", symbol: "WTRX", name: "Wrapped Tron", decimals: 6, priceId: "wrapped-tron" },
    { contract: "TCFLL5dx5ZJdKnWuesXxi1VPwjLVmWZZy9", symbol: "JST", name: "JUST", decimals: 18, priceId: "just" },
    { contract: "TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S", symbol: "SUN", name: "Sun Token", decimals: 18, priceId: "sun-token" },
    { contract: "TAFjULxiVgT4qWk6UZwjqwZXTSaGaqnVp4", symbol: "BTT", name: "BitTorrent", decimals: 18, priceId: "bittorrent" },
    { contract: "TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7", symbol: "WIN", name: "WINkLink", decimals: 6, priceId: "wink" },
  ],
  labels: {
    // The second one carries the name "Blackhole" in its own account record.
    T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb: "Null address",
    TLsV52sRDL79HXGGm9yzwKibb6BeruhUzy: "Burn address",
  },
  sources: [
    { key: "tron-publicnode", name: "PublicNode TRON", purpose: "TRON balances, tokens and account state", minIntervalMs: 2000, dailyQuota: 20_000,
      limitations: "Present state only: it answered nothing for a block of 2018. Its limits are not published." },
    { key: "trongrid", name: "TronGrid", purpose: "TRON blocks and account histories", minIntervalMs: 5000, dailyQuota: 15_000,
      limitations: "Used without a key: 100 credits a second are documented, and passing the limit suspends us for some seconds; four history pages at once were already too many. The only source of histories. How far back it keeps transfers made inside contracts is not documented." },
  ],
};
