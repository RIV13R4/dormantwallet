import type { BlockchainNetwork } from "@prisma/client";
import { adapterFor } from "../server/adapters/registry";

export async function reactivationStep(net: BlockchainNetwork, adapter = adapterFor(net.key)): Promise<Record<string, number | string>> {
  void adapter;
  return { skipped: "not built yet" };
}
