export type Pass = { from: number; step: number };

/**
 * Historical passes: first one block of every `first`, then the midpoints, then the midpoints of those...
 * Every pass spreads evenly over the whole history and no block is read twice. Null when nothing is left.
 */
export function passPlan(n: number, first: number): Pass | null {
  if (n === 0) return { from: 0, step: first };
  const step = first / 2 ** (n - 1);
  return step >= 2 ? { from: step / 2, step } : null;
}

export const countHeights = (from: number, to: number, step: number) => (to < from ? 0 : Math.floor((to - from) / step) + 1);
