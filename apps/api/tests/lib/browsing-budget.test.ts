import { describe, expect, test } from 'bun:test';
import { browsingBudgets, browsingTiers } from '@nullcommerce/shared';
import { pickBrowsingBudget } from '../../src/lib/browsing-budget';

describe('pickBrowsingBudget', () => {
  test.each([
    [0, 'quick'],
    [0.25, 'normal'],
    [0.5, 'thorough'],
    [0.75, 'casual'],
    [0.999_999, 'casual'],
  ] as const)('picks %p as %s', (draw, tier) => {
    expect(pickBrowsingBudget(() => draw).tier).toBe(tier);
  });

  test('gives the budget the limits of its tier', () => {
    expect(pickBrowsingBudget(() => 0.5)).toEqual({
      tier: 'thorough',
      max_pages: 30,
      max_products_opened: 15,
    });
  });

  test('gives every tier an equal share of draws', () => {
    const tiers = Array.from({ length: 8 }, (_, i) => pickBrowsingBudget(() => i / 8).tier);

    expect(tiers).toEqual(browsingTiers.flatMap((tier) => [tier, tier]));
  });

  test('picks a valid budget with the default random', () => {
    const budget = pickBrowsingBudget();

    expect(budget).toEqual({ tier: budget.tier, ...browsingBudgets[budget.tier] });
  });
});
