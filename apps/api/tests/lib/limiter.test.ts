import { describe, expect, test } from 'vitest';
import { createLimiter } from '../../src/lib/limiter';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createLimiter', () => {
  test('never runs more than the limit at once, and runs everything', async () => {
    const limit = createLimiter(2);
    let running = 0;
    let most = 0;
    const done: number[] = [];

    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        limit(async () => {
          running += 1;
          most = Math.max(most, running);
          await tick();
          running -= 1;
          done.push(n);
        }),
      ),
    );

    expect(most).toBe(2);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  test('frees its place when work fails', async () => {
    const limit = createLimiter(1);

    await expect(limit(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(limit(async () => 'next')).resolves.toBe('next');
  });
});
