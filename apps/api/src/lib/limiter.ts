// Runs work with at most `limit` pieces at once, across every caller. Visits from all scans share one
// limiter, so the number of browsers running never goes over it.
export function createLimiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];

  const acquire = () => {
    if (active < limit) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => waiting.push(resolve));
  };
  // A finished piece hands its place straight to the next one waiting.
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  return async <T>(work: () => Promise<T>): Promise<T> => {
    await acquire();
    try {
      return await work();
    } finally {
      release();
    }
  };
}

export type Limiter = ReturnType<typeof createLimiter>;
