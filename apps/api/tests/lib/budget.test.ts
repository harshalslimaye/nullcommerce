import { incomeLevels } from '@nullcommerce/shared';
import { describe, expect, test } from 'vitest';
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

  describe('with fewer income levels allowed', () => {
    const middleUp = ['middle', 'upper_middle', 'high'] as const;

    test.each([
      ['middle', 1000, 4600],
      ['upper_middle', 4600, 22_000],
      ['high', 22_000, 100_000],
    ] as const)('gives %s one of three wider bands', (level, min, max) => {
      expect(budgetFor(range, level, 'INR', middleUp)).toEqual({ min, max, currency: 'INR' });
    });

    test('still covers the whole range, with no gaps between bands', () => {
      const budgets = middleUp.map((level) => budgetFor(range, level, 'INR', middleUp));

      expect(budgets[0]?.min).toBe(range.min);
      expect(budgets.at(-1)?.max).toBe(range.max);
      budgets.slice(1).forEach((budget, index) => {
        expect(budget.min).toBe(budgets[index]?.max ?? Number.NaN);
      });
    });

    test('splits the range in two for two levels', () => {
      const lowest = ['low', 'lower_middle'] as const;

      expect(budgetFor(range, 'low', 'INR', lowest)).toEqual({
        min: 1000,
        max: 10_000,
        currency: 'INR',
      });
      expect(budgetFor(range, 'lower_middle', 'INR', lowest).max).toBe(100_000);
    });

    test('gives the same budgets as before when every level is allowed', () => {
      for (const level of incomeLevels) {
        expect(budgetFor(range, level, 'INR', incomeLevels)).toEqual(
          budgetFor(range, level, 'INR'),
        );
      }
    });

    test('throws for an income level that is not allowed', () => {
      expect(() => budgetFor(range, 'low', 'INR', middleUp)).toThrow(RangeError);
    });
  });

  test.each([
    ['a min of zero', { min: 0, max: 100 }],
    ['a min above the max', { min: 200, max: 100 }],
  ])('throws for %s', (_, priceRange) => {
    expect(() => budgetFor(priceRange, 'low', 'INR')).toThrow(RangeError);
  });
});
