/** Provider records created by the seed. Intervals are deliberately gentle: these are free public services. */
export const PROVIDERS = [
  { key: "blockchain-info", name: "Blockchain.com Explorer", purpose: "Bitcoin blocks and batch balances", minIntervalMs: 1500, dailyQuota: 40_000,
    limitations: "Full history since 2009. No key. Asks for low request rates and may pause us. Early pay-to-public-key coins are merged into the matching 1... address, unlike other explorers." },
  { key: "mempool-space", name: "mempool.space", purpose: "Bitcoin address history, backup for blocks", minIntervalMs: 900, dailyQuota: 60_000,
    limitations: "Full history. Undisclosed rate limits. Does not list pay-to-public-key outputs under an address." },
  { key: "blockstream", name: "Blockstream Explorer", purpose: "Bitcoin address history (second source)", minIntervalMs: 1200, dailyQuota: 20_000,
    limitations: "Full history. Undisclosed rate limits. Does not list pay-to-public-key outputs under an address." },
  { key: "eth-rpc", name: "Ethereum RPC (PublicNode or your own)", purpose: "Ethereum blocks, balances, contract check", minIntervalMs: 400, dailyQuota: 100_000,
    limitations: "All blocks readable. Balances only for the present: no archive state." },
  { key: "eth-archive", name: "Ethereum archive RPC (MEV Blocker or your own)", purpose: "Dating the last outgoing transaction of very active accounts", minIntervalMs: 1000, dailyQuota: 5_000,
    limitations: "Public endpoint meant for sending transactions. Used sparingly, as a backup." },
  { key: "blockscout", name: "Blockscout Ethereum", purpose: "Ethereum account history and tokens", minIntervalMs: 350, dailyQuota: 80_000,
    limitations: "Full history. Some answers take seconds. Token prices exist only for listed tokens." },
  { key: "coingecko", name: "CoinGecko", purpose: "EUR and USD prices", minIntervalMs: 5000, dailyQuota: 1_000,
    limitations: "Current prices only. Public tier." },
];

export const NETWORKS = [
  { key: "bitcoin", name: "Bitcoin", symbol: "BTC", decimals: 8, model: "UTXO", priceId: "bitcoin", implemented: true, enabled: true, genesisAt: "2009-01-03",
    coverageNote: "Sources hold the full history since 2009. Blocks are sampled first and filled in later, so the index is partial until coverage reaches 100%." },
  { key: "ethereum", name: "Ethereum", symbol: "ETH", decimals: 18, model: "ACCOUNT", priceId: "ethereum", implemented: true, enabled: true, genesisAt: "2015-07-30",
    coverageNote: "Sources hold the full history since 2015. Accounts funded in the genesis sale that never appeared in a transaction are not discoverable by reading blocks." },
  { key: "litecoin", name: "Litecoin", symbol: "LTC", decimals: 8, model: "UTXO", priceId: "litecoin", coverageNote: "Phase 4. No adapter yet." },
  { key: "dogecoin", name: "Dogecoin", symbol: "DOGE", decimals: 8, model: "UTXO", priceId: "dogecoin", coverageNote: "Phase 4. No adapter yet." },
  { key: "solana", name: "Solana", symbol: "SOL", decimals: 9, model: "ACCOUNT", priceId: "solana", coverageNote: "Phase 4. No adapter yet." },
  { key: "bnb", name: "BNB Chain", symbol: "BNB", decimals: 18, model: "ACCOUNT", priceId: "binancecoin", coverageNote: "Phase 4. No adapter yet." },
  { key: "polygon", name: "Polygon", symbol: "POL", decimals: 18, model: "ACCOUNT", priceId: "polygon-ecosystem-token", coverageNote: "Phase 4. No adapter yet." },
  { key: "tron", name: "TRON", symbol: "TRX", decimals: 6, model: "ACCOUNT", priceId: "tron", coverageNote: "Phase 4. No adapter yet." },
];
