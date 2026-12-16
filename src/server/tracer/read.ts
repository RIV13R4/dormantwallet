import { networkInfo } from "../../networks";
import { providerClient, ProviderRejected, ProviderUnavailable } from "../providers/client";
import { readEvm } from "./evm";
import { readSolana } from "./solana";
import { readTron } from "./tron";
import type { Reading } from "./types";
import { readUtxo } from "./utxo";

const EXPLORERS = [["mempool-space", "https://mempool.space/api"], ["blockstream", "https://blockstream.info/api"]] as const;
const REST = -32005, WAIT = [429, REST, -32014, -32016, -32019];

async function bitcoin<T>(path: string): Promise<T> {
  let last: unknown;
  for (const [key, base] of EXPLORERS) {
    const client = providerClient(key);
    if (!(await client.available())) continue;
    try { return await client.get<T>(base + path); } catch (e) { last = e; if (e instanceof ProviderRejected) break; }
  }
  throw last ?? new ProviderUnavailable("No Bitcoin explorer is available right now");
}
async function solana<T>(method: string, params: unknown[]): Promise<T> {
  const r = await providerClient("sol-mainnet-beta").post<{ result?: T; error?: { code: number; message: string } }>("https://api.mainnet-beta.solana.com", { jsonrpc: "2.0", id: 1, method, params });
  if (r.error) throw WAIT.includes(r.error.code) ? new ProviderUnavailable(`sol-mainnet-beta: ${r.error.message}`) : new Error(r.error.message.slice(0, 200));
  return r.result as T;
}

/** Worker process only, like every request to a source. */
export function readTransfers(network: string, address: string): Promise<Reading> {
  const tokens = new Set(networkInfo(network)?.tokens.map((t) => t.contract) ?? []);
  switch (network) {
    case "bitcoin": return readUtxo(bitcoin, address);
    case "litecoin": return readUtxo((path) => providerClient("litecoinspace").get(`https://litecoinspace.org/api${path}`), address);
    case "ethereum": return readEvm((q) => providerClient("eth-blockscout").get(`https://eth.blockscout.com/api/v2${q}`), address, tokens);
    case "tron": return readTron((path) => providerClient("trongrid").get(`https://api.trongrid.io${path}`), address, tokens);
    case "solana": return readSolana(solana, address);
    default: throw new Error("This network cannot be traced");
  }
}
