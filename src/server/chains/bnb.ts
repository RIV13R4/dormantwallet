import { normalizeEvm } from "../domain/address";
import { bnb as info } from "../../networks/bnb";
import { backup, EvmAdapter, evmNode, isReserved, type EvmConfig } from "../adapters/evm";
import type { Chain } from "./types";

/** The protocol collects fees here. It appears as the producer of block 0. */
const SYSTEM = "0xfffffffffffffffffffffffffffffffffffffffe";

/**
 * Pace measured from block times on 2026-12-15: 3.03 s a block at its slowest (2021 to 2023), 3 s until 2025, under 0.5 s now.
 * 28,500 blocks were a day then and are a few hours now, so dates of recent years are closer than a day.
 */
export const BNB: EvmConfig = {
  info, confirmations: 200, blockBatch: 5, historyBatch: 20, statesPerRequest: 25,
  firstStep: 65_536, blocksPerYear: 67_800_000, day: 28_500,
  genesisTime: 1_598_671_449, // block 1
  skip: (a) => isReserved(a) || a === SYSTEM, checkStates: true,
};

function build() {
  const blast = evmNode(info, "bnb-blast", "https://bsc-mainnet.public.blastapi.io");
  const drpc = evmNode(info, "bnb-drpc", "https://bsc.drpc.org", { batch: 2 });
  // With one request a second, half a second of waiting lets more wallets share each one.
  return new EvmAdapter(BNB, [evmNode(info, "bnb-publicnode", "https://bsc-rpc.publicnode.com"), backup(drpc), backup(blast)], [blast, backup(drpc)], 500);
}

export const bnb: Chain = { normalize: normalizeEvm, build };
