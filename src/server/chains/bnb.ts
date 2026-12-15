import type { Chain } from "./types";

export const bnb: Chain = { normalize: () => null, build: () => { throw new Error("No adapter yet"); } };
