import { ProviderClient } from "../providers/client";
import { normalizeSolana } from "../domain/address-solana";
import { SolanaAdapter } from "../adapters/solana";
import type { Chain } from "./types";

export const solana: Chain = { normalize: normalizeSolana, build: () => new SolanaAdapter(new ProviderClient("sol-mainnet-beta"), "https://api.mainnet-beta.solana.com") };
