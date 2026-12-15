import type { ChainAdapter } from "../adapters/types";

/** `build` runs once, only in the worker process: it creates the rate-limited clients of its sources. */
export type Chain = { normalize(address: string): string | null; build(): ChainAdapter };
