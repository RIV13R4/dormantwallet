import type { Chain } from "./types";

export const litecoin: Chain = { normalize: () => null, build: () => { throw new Error("No adapter yet"); } };
