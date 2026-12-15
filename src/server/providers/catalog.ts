/** Provider records created by the seed. Intervals are deliberately gentle: these are free public services. */
export const PROVIDERS: { key: string; name: string; purpose: string; minIntervalMs: number; dailyQuota: number | null; limitations: string }[] = [
  { key: "blockchain-info", name: "Blockchain.com Explorer", purpose: "Bitcoin batch balances and large blocks", minIntervalMs: 6000, dailyQuota: 40_000,
    limitations: "Full history since 2009. No key. Asks for low request rates and may pause us. Early pay-to-public-key coins are merged into the matching 1... address, unlike other explorers." },
  { key: "mempool-space", name: "mempool.space", purpose: "Bitcoin address history and small blocks", minIntervalMs: 1400, dailyQuota: 60_000,
    limitations: "Full history. Undisclosed rate limits. Does not list pay-to-public-key outputs under an address." },
  { key: "blockstream", name: "Blockstream Explorer", purpose: "Bitcoin address history and small blocks (second source)", minIntervalMs: 1200, dailyQuota: 20_000,
    limitations: "Full history. Undisclosed rate limits. Does not list pay-to-public-key outputs under an address." },
  { key: "eth-own", name: "Your own Ethereum node", purpose: "Used when ETH_RPC_URL is set", minIntervalMs: 100, dailyQuota: null,
    limitations: "Not used unless ETH_RPC_URL is set. Set ETH_RPC_IS_ARCHIVE=1 if it serves past state." },
  { key: "eth-publicnode", name: "PublicNode Ethereum", purpose: "Ethereum blocks and present balances", minIntervalMs: 2000, dailyQuota: 40_000,
    limitations: "No past state without a token. Some of its servers lack old blocks. Pauses us when used fast." },
  { key: "eth-blast", name: "Blast Ethereum", purpose: "Ethereum account history (archive), blocks and balances", minIntervalMs: 250, dailyQuota: 150_000,
    limitations: "Full archive state. Public endpoint without guarantees: it may change or disappear." },
  { key: "eth-mevblocker", name: "MEV Blocker Ethereum", purpose: "Backup for account history", minIntervalMs: 2500, dailyQuota: 5_000,
    limitations: "Archive state, but meant for sending transactions. Used only when Blast is paused." },
  { key: "coingecko", name: "CoinGecko", purpose: "EUR and USD prices of coins and tokens", minIntervalMs: 5000, dailyQuota: 1_000,
    limitations: "Current prices only. Public tier." },
];

export const NETWORKS = [
  { key: "bitcoin", name: "Bitcoin", symbol: "BTC", decimals: 8, model: "UTXO", priceId: "bitcoin", implemented: true, enabled: true, genesisAt: "2009-01-03",
    coverageNote: "Sources hold the full history since 2009. Blocks are sampled first and filled in later, so the index is partial until coverage reaches 100%." },
  { key: "ethereum", name: "Ethereum", symbol: "ETH", decimals: 18, model: "ACCOUNT", priceId: "ethereum", implemented: true, enabled: true, genesisAt: "2015-07-30",
    coverageNote: "Sources hold the full history since 2015. Accounts that only received internal transfers, or were funded in the genesis sale and never used, do not appear in blocks and cannot be discovered this way." },
  { key: "litecoin", name: "Litecoin", symbol: "LTC", decimals: 8, model: "UTXO", priceId: "litecoin", coverageNote: "Phase 4. No adapter yet." },
  { key: "dogecoin", name: "Dogecoin", symbol: "DOGE", decimals: 8, model: "UTXO", priceId: "dogecoin", coverageNote: "Phase 4. No adapter yet." },
  { key: "solana", name: "Solana", symbol: "SOL", decimals: 9, model: "ACCOUNT", priceId: "solana", coverageNote: "Phase 4. No adapter yet." },
  { key: "bnb", name: "BNB Chain", symbol: "BNB", decimals: 18, model: "ACCOUNT", priceId: "binancecoin", coverageNote: "Phase 4. No adapter yet." },
  { key: "polygon", name: "Polygon", symbol: "POL", decimals: 18, model: "ACCOUNT", priceId: "polygon-ecosystem-token", coverageNote: "Phase 4. No adapter yet." },
  { key: "tron", name: "TRON", symbol: "TRX", decimals: 6, model: "ACCOUNT", priceId: "tron", coverageNote: "Phase 4. No adapter yet." },
];
