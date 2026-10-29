import { describe, expect, test } from 'bun:test';
import type { AgentResults } from '../../src/agents/run';
import { buildProfile } from '../../src/lib/build-profile';

const results: AgentResults = {
  identity: {
    name: 'Jaipur Watch Company',
    description: 'Sells watches and watch straps for shoppers in India.',
  },
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [
    {
      name: 'Watches',
      role: 'core',
      pages: ['https://jaipur.watch/collections/all-watches'],
      priceText: { min: 'MRP ₹27,000', max: 'MRP ₹1,75,000' },
      priceRange: { min: 27_000, max: 175_000 },
    },
    {
      name: 'Watch straps',
      role: 'secondary',
      pages: ['https://jaipur.watch/collections/straps'],
      priceText: null,
      priceRange: null,
    },
  ],
};

describe('buildProfile', () => {
  test('keeps the market and each category name, role and price range', () => {
    expect(buildProfile(results)).toEqual({
      version: 1,
      market: { country: 'IN', language: 'en-IN', currency: 'INR' },
      categories: [
        { name: 'Watches', role: 'core', priceRange: { min: 27_000, max: 175_000 } },
        { name: 'Watch straps', role: 'secondary', priceRange: null },
      ],
    });
  });

  test('throws when there are no categories', () => {
    expect(() => buildProfile({ ...results, categories: [] })).toThrow();
  });

  test('throws when prices are given but the currency is unknown', () => {
    expect(() =>
      buildProfile({ ...results, market: { ...results.market, currency: null } }),
    ).toThrow();
  });

  test('throws when a price range is out of order', () => {
    const [watches] = results.categories;
    if (!watches) throw new Error('Expected a category');

    expect(() =>
      buildProfile({
        ...results,
        categories: [{ ...watches, priceRange: { min: 9000, max: 5000 } }],
      }),
    ).toThrow();
  });
});
