// Spaces out page loads to each store, across all of its shoppers' visits, so several shoppers never
// load a store faster than one would. The gap is the store's robots.txt crawl delay, or our minimum.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createStoreTurns({ now = () => Date.now(), wait = sleep } = {}) {
  // When each store may next be loaded.
  const nextAt = new Map<string, number>();

  // A function to await before each page load to `origin`.
  return (origin: string, gapMs: number) => async () => {
    const at = Math.max(now(), nextAt.get(origin) ?? 0);
    nextAt.set(origin, at + gapMs);
    const delay = at - now();
    if (delay > 0) await wait(delay);
  };
}

export type StoreTurns = ReturnType<typeof createStoreTurns>;
