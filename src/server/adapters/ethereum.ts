import { ethereum } from "../../networks/ethereum";
import { EvmAdapter, type Node } from "./evm";

export class EthereumAdapter extends EvmAdapter {
  constructor(nodes: Node[], archives: Node[], gatherMs?: number, retryMs?: number) {
    super({
      info: ethereum, confirmations: 12, blockBatch: 10, historyBatch: 30, statesPerRequest: 25,
      firstStep: 16_384, blocksPerYear: 2_628_000, day: 7200, genesisTime: 1_438_269_973,
    }, nodes, archives, gatherMs, retryMs);
  }
}
