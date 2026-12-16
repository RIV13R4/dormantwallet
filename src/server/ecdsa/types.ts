/** A single ECDSA signature extracted from a public transaction. */
export type Sig = {
  txHash: string;
  txTime?: number; // ms since epoch
  inputIndex?: number; // Bitcoin: which input
  r: string; // 64 hex chars (32 bytes)
  s: string; // 64 hex chars (32 bytes)
  v?: number; // Ethereum: raw v value from the tx
};

export type FindingSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

export type EcdsaFinding = {
  severity: FindingSeverity;
  code: string;
  title: string;
  detail: string;
  txHashes: string[];
};

export type EcdsaResult = {
  txCount: number;
  sigCount: number;
  findings: EcdsaFinding[];
  /** True when the tx history was cut off (too many txs) */
  partial: boolean;
  note?: string;
};

/** Networks the ECDSA module supports. These all use secp256k1. */
export const ECDSA_NETWORKS = ["bitcoin", "ethereum", "litecoin"] as const;
export type EcdsaNetwork = (typeof ECDSA_NETWORKS)[number];
