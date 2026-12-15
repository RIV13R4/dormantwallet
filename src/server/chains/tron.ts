import type { Chain } from "./types";

export const tron: Chain = { normalize: () => null, build: () => { throw new Error("No adapter yet"); } };
