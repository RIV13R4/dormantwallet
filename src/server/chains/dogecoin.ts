import type { Chain } from "./types";

export const dogecoin: Chain = { normalize: () => null, build: () => { throw new Error("No adapter yet"); } };
