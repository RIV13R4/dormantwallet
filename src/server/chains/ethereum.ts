import { env } from "../env";
import { normalizeEvm } from "../domain/address";
import { ethereum as info } from "../../networks/ethereum";
import { EthereumAdapter } from "../adapters/ethereum";
import { backup, evmNode, type Node } from "../adapters/evm";
import type { Chain } from "./types";

function build() {
  const blast = evmNode(info, "eth-blast", "https://eth-mainnet.public.blastapi.io");
  const tenderly = evmNode(info, "eth-tenderly", "https://mainnet.gateway.tenderly.co", { batch: 8 });
  const own = env().ETH_RPC_URL;
  const mine = own ? [evmNode(info, "eth-own", own)] : [];
  // Your own archive goes before the shared ones.
  const first = env().ETH_RPC_IS_ARCHIVE ? mine.map(([client, url, o]): Node => [client, url, { ...o, tier: -1 }]) : [];
  return new EthereumAdapter(
    [...mine, evmNode(info, "eth-publicnode", "https://ethereum-rpc.publicnode.com"), blast, backup(tenderly)],
    [...first, blast, tenderly, backup(evmNode(info, "eth-mevblocker", "https://rpc.mevblocker.io"))],
  );
}

export const ethereum: Chain = { normalize: normalizeEvm, build };
