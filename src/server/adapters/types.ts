export type Participant = { address: string; tx: string };
export type ScannedBlock = {
  height: number; hash: string; time: Date; txCount: number;
  participants: Participant[]; unaddressed: number; source: string;
};
/** txCount: every transaction on UTXO chains, only those SENT (the nonce) on account chains. */
export type BalanceReading = { balance: bigint; totalReceived: bigint | null; txCount: number | null };
export type Movement = { hash: string; height: number | null; time: Date; direction: "IN" | "OUT"; amount: bigint };
export type TokenReading = { contract: string; symbol: string; name: string; decimals: number; amount: bigint; priceUsd: string };
export type HistoryReading = {
  kind: "ACCOUNT" | "CONTRACT";
  /** Newest first, as many as were loaded. */
  movements: Movement[];
  firstActivityAt: Date | null;
  lastIncomingAt: Date | null;
  lastOutgoingAt: Date | null;
  neverSpent: boolean | null;
  complete: boolean;
  /** The loaded movements add up exactly to the current balance. */
  reconciled: boolean;
  notes: string[];
  tokens?: TokenReading[];
};

/**
 * One implementation per chain family. Balance rules are chain specific on purpose:
 * UTXO sums, account state and token contracts are not interchangeable.
 */
export interface ChainAdapter {
  readonly key: string;
  readonly confirmations: number;
  readonly blockBatch: number;
  readonly balanceBatch: number;
  /** Distance between sampled blocks on the first historical pass. A power of two, halved on later passes. */
  readonly firstStep: number;
  readonly blocksPerYear: number;
  normalize(address: string): string | null;
  tip(): Promise<number>;
  blocks(heights: number[]): Promise<ScannedBlock[]>;
  /** Addresses the source refuses are left out of the map. */
  balances(addresses: string[]): Promise<Map<string, BalanceReading>>;
  history(address: string, current: BalanceReading): Promise<HistoryReading>;
}
