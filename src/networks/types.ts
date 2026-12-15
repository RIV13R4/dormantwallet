/** Plain facts about a network, safe to import anywhere, the browser included. Code that talks to it lives in src/server/chains. */
export type TokenInfo = { contract: string; symbol: string; name: string; decimals: number; /** CoinGecko id */ priceId: string };
export type SourceInfo = { key: string; name: string; purpose: string; minIntervalMs: number; dailyQuota: number | null; limitations: string };
export type NetworkInfo = {
  key: string;
  name: string;
  symbol: string;
  decimals: number;
  model: "UTXO" | "ACCOUNT";
  priceId: string;
  implemented: boolean;
  /** Switched on when the network is first created. After that, Settings decides. */
  enabled: boolean;
  genesisAt?: string;
  coverageNote: string;
  /** false: too many blocks to read them all. Movements are noticed by rechecking classified wallets instead. */
  followsBlocks: boolean;
  explorer: { tx: string; address: string };
  /** A short, verified list on purpose: anyone can airdrop a worthless token and give it an invented price. */
  tokens: TokenInfo[];
  /** Publicly documented special addresses, kept out of the dormancy rankings. Short and certain. */
  labels: Record<string, string>;
  sources: SourceInfo[];
};
