import { normalizeEvm } from "../domain/address";
import { polygon as info } from "../../networks/polygon";
import { backup, EvmAdapter, evmNode, isReserved, type EvmConfig } from "../adapters/evm";
import type { Chain } from "./types";

/**
 * Pace measured from block times on 2026-12-15: 2.06 to 2.31 s a block until 2025, 1.5 s now.
 * Deposits from Ethereum arrive in a transaction from the null address to the null address. Account state includes them.
 */
export const POLYGON: EvmConfig = {
  // Four states are 8 calls, what both archives take in one request.
  info, confirmations: 256, blockBatch: 5, historyBatch: 20, statesPerRequest: 4,
  firstStep: 65_536, blocksPerYear: 18_800_000, day: 37_000,
  genesisTime: 1_590_856_200, // block 1
  skip: isReserved, checkStates: true,
};

function build() {
  const tenderly = evmNode(info, "polygon-tenderly", "https://polygon.gateway.tenderly.co", { batch: 8 });
  const drpc = evmNode(info, "polygon-drpc", "https://polygon.drpc.org", { batch: 8 });
  return new EvmAdapter(POLYGON, [evmNode(info, "polygon-publicnode", "https://polygon-bor-rpc.publicnode.com"), backup(drpc), backup(tenderly)], [tenderly, drpc]);
}

export const polygon: Chain = { normalize: normalizeEvm, build };
