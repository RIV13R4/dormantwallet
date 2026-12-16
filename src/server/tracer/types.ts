/** Plain types and constants of the Wallet Tracer, safe to import from the browser. */

/** Networks with a free public source that lists the transfers of an address. */
export const TRACEABLE = ["bitcoin", "ethereum", "litecoin", "tron", "solana"];
export const MAX_OPENED = 60;

export type Transfer = {
  tx: string;
  /** Tells apart several transfers between the same two addresses in one transaction. */
  n: number;
  at: number;
  /** null: new coins, from mining or issuance. */
  from: string | null;
  to: string;
  /** "" is the coin of the network, otherwise the contract of a listed token. */
  asset: string;
  amount: string;
  kind: "NATIVE" | "INTERNAL" | "TOKEN";
  /** The transaction had several senders and this is the share of one of them. */
  shared?: boolean;
  /** The transaction has the shape of a CoinJoin: who paid whom cannot be known. */
  mixed?: boolean;
};
export type Reading = {
  /** Newest first. */
  transfers: Transfer[];
  /** Addresses that signed the same transactions as this one, with the number of transactions. */
  together: { address: string; txs: number }[];
  /** Counterparties that are smart contracts, where the network says so. */
  contracts?: string[];
  txsRead: number;
  txsTotal: number | null;
  /** Everything the source lists was read. */
  complete: boolean;
  /** The oldest transactions were read, so the first receipts are known. */
  fromStart: boolean;
  /** Too many transactions to follow: an exchange, a service or a contract, usually. */
  busy: boolean;
  notes: string[];
};

export type KnownKind = "SANCTIONED" | "EXCHANGE" | "MIXER" | "BRIDGE" | "NAMED";
export type Known = { name: string; kind: KnownKind; source: string };
export type Direction = "BACK" | "FORWARD";
