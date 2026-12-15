type Waiting<T, R> = { item: T; done: (r: R) => void; fail: (e: unknown) => void };

/**
 * Calls made within `ms()` of each other travel together: `pack` splits them into requests and `run`
 * answers one request, in order. Wallets analysed at the same time share requests this way.
 */
export function gather<T, R>(pack: (items: T[]) => T[][], run: (items: T[]) => Promise<R[]>, ms: () => number) {
  let waiting: Waiting<T, R>[] = [];
  let timer: NodeJS.Timeout | undefined;
  const flush = () => {
    const all = waiting;
    waiting = [];
    timer = undefined;
    let from = 0;
    for (const items of pack(all.map((w) => w.item))) {
      const group = all.slice(from, (from += items.length));
      run(items).then((r) => group.forEach((w, i) => w.done(r[i])), (e) => group.forEach((w) => w.fail(e)));
    }
  };
  return (item: T) => new Promise<R>((done, fail) => {
    waiting.push({ item, done, fail });
    timer ??= setTimeout(flush, ms());
  });
}

/** Consecutive groups of at most `count` items whose weights add up to at most `max`. */
export function packs<T>(items: T[], count: number, max = Infinity, weight: (t: T) => number = () => 0): T[][] {
  const out: T[][] = [];
  let sum = 0;
  for (const x of items) {
    const w = weight(x);
    const last = out.at(-1);
    if (last && last.length < count && sum + w <= max) { last.push(x); sum += w; } else { out.push([x]); sum = w; }
  }
  return out;
}
