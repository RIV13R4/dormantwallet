import type { Chain } from "./types";

export const polygon: Chain = { normalize: () => null, build: () => { throw new Error("No adapter yet"); } };
