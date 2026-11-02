import { describe, expect, test } from 'bun:test';
import { mustConfirmItems } from '@nullcommerce/shared';
import { pickMustConfirm } from '../../src/lib/must-confirm';
import { seeded } from '../helpers/random';

describe('pickMustConfirm', () => {
  test.each([1, 3, 5])('returns %d items', (count) => {
    expect(pickMustConfirm(count, seeded(1))).toHaveLength(count);
  });

  test('never picks an item twice', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const items = pickMustConfirm(6, seeded(seed));

      expect(new Set(items).size).toBe(items.length);
    }
  });

  test('picks only known items', () => {
    for (const item of pickMustConfirm(6, seeded(1))) {
      expect(mustConfirmItems).toContain(item);
    }
  });

  test('can pick every item', () => {
    const picked = new Set<string>();
    for (let seed = 1; seed <= 50; seed += 1) {
      for (const item of pickMustConfirm(3, seeded(seed))) picked.add(item);
    }

    expect([...picked].toSorted()).toEqual([...mustConfirmItems].toSorted());
  });

  test('returns every item when asked for all of them', () => {
    expect(pickMustConfirm(mustConfirmItems.length, seeded(1)).toSorted()).toEqual(
      [...mustConfirmItems].toSorted(),
    );
  });

  test('takes the first remaining item for a draw of 0', () => {
    expect(pickMustConfirm(3, () => 0)).toEqual(mustConfirmItems.slice(0, 3));
  });

  test('gives the same items in the same order for the same seed', () => {
    expect(pickMustConfirm(4, seeded(7))).toEqual(pickMustConfirm(4, seeded(7)));
  });

  test('returns no items for a count of 0', () => {
    expect(pickMustConfirm(0, seeded(1))).toEqual([]);
  });

  test('picks valid items with the default random', () => {
    const items = pickMustConfirm(3);

    expect(items).toHaveLength(3);
    for (const item of items) expect(mustConfirmItems).toContain(item);
  });

  test.each([-1, 2.5, Number.NaN, mustConfirmItems.length + 1])('throws for %p items', (count) => {
    expect(() => pickMustConfirm(count, seeded(1))).toThrow(RangeError);
  });
});
