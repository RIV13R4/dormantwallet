import type { Chain } from "./types";

export const solana: Chain = { normalize: () => null, build: () => { throw new Error("No adapter yet"); } };
