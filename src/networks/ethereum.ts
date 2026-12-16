import type { NetworkInfo } from "./types";

export const ethereum: NetworkInfo = {
  key: "ethereum", name: "Ethereum", symbol: "ETH", decimals: 18, model: "ACCOUNT", priceId: "ethereum",
  implemented: true, enabled: true, genesisAt: "2015-07-30",
  coverageNote: "Sources hold the full history since 2015. Accounts that only received internal transfers, or were funded in the genesis sale and never used, do not appear in blocks and cannot be discovered this way.",
  followsBlocks: true,
  explorer: { tx: "https://eth.blockscout.com/tx/", address: "https://eth.blockscout.com/address/" },
  tokens: [
    // Symbol and decimals checked on chain on 2026-12-15.
    { contract: "0xdac17f958d2ee523a2206206994597c13d831ec7", symbol: "USDT", name: "Tether", decimals: 6, priceId: "tether" },
    { contract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", symbol: "USDC", name: "USD Coin", decimals: 6, priceId: "usd-coin" },
    { contract: "0x6b175474e89094c44da98b954eedeac495271d0f", symbol: "DAI", name: "Dai", decimals: 18, priceId: "dai" },
    { contract: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", symbol: "WETH", name: "Wrapped Ether", decimals: 18, priceId: "weth" },
    { contract: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", symbol: "WBTC", name: "Wrapped Bitcoin", decimals: 8, priceId: "wrapped-bitcoin" },
    { contract: "0x514910771af9ca656af840dff83e8264ecf986ca", symbol: "LINK", name: "Chainlink", decimals: 18, priceId: "chainlink" },
    { contract: "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984", symbol: "UNI", name: "Uniswap", decimals: 18, priceId: "uniswap" },
    { contract: "0xae7ab96520de3a18e5e111b5eaab095312d7fe84", symbol: "stETH", name: "Lido Staked Ether", decimals: 18, priceId: "staked-ether" },
    { contract: "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce", symbol: "SHIB", name: "Shiba Inu", decimals: 18, priceId: "shiba-inu" },
    { contract: "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2", symbol: "MKR", name: "Maker", decimals: 18, priceId: "maker" },
    { contract: "0x0d8775f648430679a709e98d2b0cb6250d2887ef", symbol: "BAT", name: "Basic Attention Token", decimals: 18, priceId: "basic-attention-token" },
    { contract: "0xd26114cd6ee289accf82350c8d8487fedb8a0c07", symbol: "OMG", name: "OMG Network", decimals: 18, priceId: "omisego" },
  ],
  labels: {
    "0x0000000000000000000000000000000000000000": "Null address",
    "0x000000000000000000000000000000000000dead": "Burn address",
  },
  sources: [
    { key: "eth-own", name: "Your own Ethereum node", purpose: "Used when ETH_RPC_URL is set", minIntervalMs: 100, dailyQuota: null,
      limitations: "Not used unless ETH_RPC_URL is set. Set ETH_RPC_IS_ARCHIVE=1 if it serves past state." },
    { key: "eth-publicnode", name: "PublicNode Ethereum", purpose: "Ethereum blocks and present balances", minIntervalMs: 2000, dailyQuota: 40_000,
      limitations: "No past state without a token. Some of its servers lack old blocks. Pauses us when used fast." },
    { key: "eth-blast", name: "Blast Ethereum", purpose: "Ethereum account history (archive), blocks and balances", minIntervalMs: 250, dailyQuota: 150_000,
      limitations: "Full archive state. Public endpoint without guarantees: it may change or disappear." },
    { key: "eth-tenderly", name: "Tenderly Ethereum", purpose: "Ethereum account history (archive), shared with Blast. Backup for blocks and balances", minIntervalMs: 1500, dailyQuota: 40_000,
      limitations: "Full archive state. 20 calls a second and 1 GB a day for each IP address, all its networks together, so it gets 8 calls in each request." },
    { key: "eth-blockscout", name: "Blockscout Ethereum", purpose: "Wallet Tracer: transfers of an Ethereum address", minIntervalMs: 800, dailyQuota: 8_000,
      limitations: "Public explorer without a key. The tracer reads the latest 400 records of each kind and the first 150 transactions." },
    { key: "eth-mevblocker", name: "MEV Blocker Ethereum", purpose: "Backup for account history", minIntervalMs: 2500, dailyQuota: 5_000,
      limitations: "Archive state, but meant for sending transactions. Used only when Blast and Tenderly are paused." },
  ],
};
