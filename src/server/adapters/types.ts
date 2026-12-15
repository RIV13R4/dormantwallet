export type Participant = { address: string; tx: string };
export type ScannedBlock = {
  height: number; hash: string; time: Date; txCount: number;
  participants: Participant[]; unaddressed: number; source: string;
};
/** txCount: every transaction of the address on UTXO chains, null on account chains (see sentCount). */
export type BalanceReading = { balance: bigint; totalReceived: bigint | null; txCount: number | null };
export type Movement = { hash: string; height: number | null; time: Date; direction: "IN" | "OUT"; amount: bigint };
/** One per token in the list of the chain, zero included. */
export type TokenReading = { contract: string; amount: bigint };
export type HistoryReading = {
  kind: "ACCOUNT" | "CONTRACT";
  /** Newest first, as many as were loaded. */
  movements: Movement[];
  firstActivityAt: Date | null;
  lastIncomingAt: Date | null;
  lastOutgoingAt: Date | null;
  neverSpent: boolean | null;
  /** The dates above take the whole life of the address into account, not a part of it. */
  complete: boolean;
  /** Something newer than the dates above may exist. The last activity is unknown then, and no older sighting may stand in for it. */
  maybeNewer?: boolean;
  /** The history agrees exactly with the current balance. */
  reconciled: boolean;
  notes: string[];
  tokens?: TokenReading[];
  /** Account chains: transactions sent, read together with the history. */
  sentCount?: number;
  /** How far the dates may be from the real ones. */
  toleranceMs?: number;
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
  /** Wallets analysed at the same time. */
  readonly historyBatch: number;
  /** Distance between sampled blocks on the first historical pass. A power of two, halved on later passes. */
  readonly firstStep: number;
  readonly blocksPerYear: number;
  normalize(address: string): string | null;
  tip(): Promise<number>;
  blocks(heights: number[]): Promise<ScannedBlock[]>;
  /** Addresses the source refuses are left out of the map. */
  balances(addresses: string[]): Promise<Map<string, BalanceReading>>;
  /** `exact`: spend more requests to locate the precise transactions, where that makes a difference. */
  history(address: string, current: BalanceReading, exact?: boolean): Promise<HistoryReading>;
}
