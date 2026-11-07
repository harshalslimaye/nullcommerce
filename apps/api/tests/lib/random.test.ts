import { describe, expect, test } from 'bun:test';
import { pickOne } from '../../src/lib/random';

describe('pickOne', () => {
  test.each([
    [0, 'a'],
    [0.5, 'b'],
    [0.999_999, 'b'],
  ])('picks by the draw: %p', (draw, item) => {
    expect(pickOne(['a', 'b'], () => draw)).toBe(item);
  });

  test('throws when there is nothing to pick', () => {
    expect(() => pickOne([])).toThrow(RangeError);
  });
});
