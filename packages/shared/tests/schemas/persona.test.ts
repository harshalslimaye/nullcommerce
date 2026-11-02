import { describe, expect, test } from 'bun:test';
import { browsingBudgets, browsingTiers } from '../../src/schemas/persona';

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
