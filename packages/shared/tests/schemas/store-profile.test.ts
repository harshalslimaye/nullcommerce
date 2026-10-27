import { describe, expect, test } from 'bun:test';
import { type StoreProfile, storeProfileSchema } from '../../src/schemas/store-profile';

const validProfile: StoreProfile = {
  version: 1,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [
    {
      name: 'Watches',
      role: 'core',
      priceRange: { min: 120000, max: 1800000 },
    },
  ],
};

describe('storeProfileSchema', () => {
  test('accepts a complete profile', () => {
    expect(storeProfileSchema.parse(validProfile)).toEqual(validProfile);
  });

  test('accepts unknown market fields when no prices are given', () => {
    const profile = {
      ...validProfile,
      market: { country: null, language: null, currency: null },
      categories: [{ name: 'Watches', role: 'core', priceRange: null }],
    };

    expect(storeProfileSchema.safeParse(profile).success).toBe(true);
  });

  test('requires a currency when any category has prices', () => {
    const result = storeProfileSchema.safeParse({
      ...validProfile,
      market: { ...validProfile.market, currency: null },
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['market', 'currency']);
  });

  test('requires at least one category', () => {
    expect(storeProfileSchema.safeParse({ ...validProfile, categories: [] }).success).toBe(false);
  });

  test('rejects a price range out of order', () => {
    const result = storeProfileSchema.safeParse({
      ...validProfile,
      categories: [{ name: 'Watches', role: 'core', priceRange: { min: 900, max: 500 } }],
    });

    expect(result.success).toBe(false);
  });

  test('rejects fractional prices', () => {
    const result = storeProfileSchema.safeParse({
      ...validProfile,
      categories: [{ name: 'Watches', role: 'core', priceRange: { min: 12.5, max: 30 } }],
    });

    expect(result.success).toBe(false);
  });

  test('rejects a blank category name', () => {
    const result = storeProfileSchema.safeParse({
      ...validProfile,
      categories: [{ name: '   ', role: 'core', priceRange: null }],
    });

    expect(result.success).toBe(false);
  });

  test('rejects an unsupported version', () => {
    expect(storeProfileSchema.safeParse({ ...validProfile, version: 2 }).success).toBe(false);
  });
});
