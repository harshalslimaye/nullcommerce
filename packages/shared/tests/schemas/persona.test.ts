import { describe, expect, test } from 'bun:test';
import {
  browsingBudgets,
  browsingTiers,
  mustConfirmGroups,
  mustConfirmItems,
} from '../../src/schemas/persona';

describe('mustConfirmItems', () => {
  test('lists every item of every group, in group order', () => {
    expect(mustConfirmItems).toEqual(Object.values(mustConfirmGroups).flat());
  });

  test('has no item twice', () => {
    expect(new Set(mustConfirmItems).size).toBe(mustConfirmItems.length);
  });

  test('has 13 items in 5 groups', () => {
    expect(mustConfirmItems).toHaveLength(13);
    expect(Object.keys(mustConfirmGroups)).toHaveLength(5);
  });
});

describe('browsingBudgets', () => {
  test('has a budget for every tier', () => {
    expect(Object.keys(browsingBudgets)).toEqual([...browsingTiers]);
  });

  test.each(browsingTiers)('%s allows no more products than pages', (tier) => {
    const budget = browsingBudgets[tier];

    expect(budget.max_products_opened).toBeLessThanOrEqual(budget.max_pages);
  });

  test('gives each tier more time than the one before', () => {
    const pages = browsingTiers.map((tier) => browsingBudgets[tier].max_pages);

    expect(pages).toEqual(pages.toSorted((a, b) => a - b));
  });
});
