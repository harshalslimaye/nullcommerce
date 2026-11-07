import { describe, expect, test } from 'bun:test';
import { incomeLevels } from '@nullcommerce/shared';
import { budgetFor } from '../../src/lib/budget';

const range = { min: 1000, max: 100_000 };

describe('budgetFor', () => {
  test.each([
    ['low', 1000, 2500],
    ['lower_middle', 2500, 6300],
    ['middle', 6300, 16_000],
    ['upper_middle', 16_000, 40_000],
    ['high', 40_000, 100_000],
  ] as const)('gives %s its own band', (level, min, max) => {
    expect(budgetFor(range, level, 'INR')).toEqual({ min, max, currency: 'INR' });
  });

  test('rises with income, with each band starting where the last one ended', () => {
    const budgets = incomeLevels.map((level) => budgetFor(range, level, 'INR'));

    budgets.slice(1).forEach((budget, index) => {
      expect(budget.min).toBe(budgets[index]?.max ?? Number.NaN);
    });
  });

  test('stays inside the range when rounding would move an end past it', () => {
    const uneven = { min: 1234, max: 129_999 };

    expect(budgetFor(uneven, 'low', 'INR').min).toBe(1234);
    expect(budgetFor(uneven, 'high', 'INR').max).toBe(129_999);
  });

  test('always lies inside the range, with min no higher than max', () => {
    for (const priceRange of [
      { min: 1, max: 2 },
      { min: 99, max: 101 },
      { min: 249, max: 399 },
      { min: 7, max: 1_299_999 },
    ]) {
      for (const level of incomeLevels) {
        const { min, max } = budgetFor(priceRange, level, 'INR');

        expect(min).toBeGreaterThanOrEqual(priceRange.min);
        expect(max).toBeLessThanOrEqual(priceRange.max);
        expect(min).toBeLessThanOrEqual(max);
      }
    }
  });

  test('gives every level the same amount when the range has one price', () => {
    for (const level of incomeLevels) {
      expect(budgetFor({ min: 499, max: 499 }, level, 'INR')).toEqual({
        min: 499,
        max: 499,
        currency: 'INR',
      });
    }
  });

  test.each([
    ['a min of zero', { min: 0, max: 100 }],
    ['a min above the max', { min: 200, max: 100 }],
  ])('throws for %s', (_, priceRange) => {
    expect(() => budgetFor(priceRange, 'low', 'INR')).toThrow(RangeError);
  });
});
