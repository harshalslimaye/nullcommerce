import { describe, expect, test } from 'vitest';
import { createStoreTurns } from '../../src/lib/store-turns';

// A clock that only moves when the code waits, recording each wait.
const fakeClock = () => {
  let time = 0;
  const waits: number[] = [];
  return {
    waits,
    now: () => time,
    wait: async (ms: number) => {
      waits.push(ms);
      time += ms;
    },
  };
};

describe('createStoreTurns', () => {
  test('spaces page loads to one store, across all its visits', async () => {
    const clock = fakeClock();
    const turns = createStoreTurns(clock);
    const first = turns('https://a.example', 1000);
    const second = turns('https://a.example', 1000);

    await first();
    await second();
    await first();

    expect(clock.waits).toEqual([1000, 1000]);
  });

  test('keeps each store apart', async () => {
    const clock = fakeClock();
    const turns = createStoreTurns(clock);

    await turns('https://a.example', 1000)();
    await turns('https://b.example', 1000)();

    expect(clock.waits).toEqual([]);
  });
});
