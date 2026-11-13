import { describe, expect, test } from 'vitest';
import {
  categoriserOutputSchema,
  identitySchema,
  readProfile,
  type StoreProfile,
  storeProfileSchema,
} from '../../src/schemas/store';

const validProfile: StoreProfile = {
  version: 2,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [
    {
      name: 'Watches',
      role: 'core',
      priceRange: { min: 1200, max: 18000 },
    },
  ],
  audience: null,
};

const audience = {
  age: { min: 25, max: 60 },
  gender: null,
  incomeLevels: ['middle', 'upper_middle', 'high'],
  reason: 'Watches start at ₹15,000, so most shoppers have a middle income or above.',
  pages: ['https://example-watches.in/collections/watches'],
} as const;

describe('storeProfileSchema', () => {
  test('accepts a complete profile', () => {
    expect(storeProfileSchema.parse(validProfile)).toEqual(validProfile);
  });

  test('accepts a suggested audience', () => {
    const profile = { ...validProfile, audience };

    expect(storeProfileSchema.parse(profile)).toEqual(profile);
  });

  test('rejects an audience that breaks its rules', () => {
    const result = storeProfileSchema.safeParse({
      ...validProfile,
      audience: { ...audience, age: { min: 25, max: 30 } },
    });

    expect(result.success).toBe(false);
  });

  test('requires the audience field, even when there is none', () => {
    const { audience: _, ...withoutAudience } = validProfile;

    expect(storeProfileSchema.safeParse(withoutAudience).success).toBe(false);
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
    expect(storeProfileSchema.safeParse({ ...validProfile, version: 3 }).success).toBe(false);
  });
});

describe('readProfile', () => {
  const { audience: _, ...version1Fields } = validProfile;
  const version1 = { ...version1Fields, version: 1 };

  test('reads the current version as it is', () => {
    const profile = { ...validProfile, audience };

    expect(readProfile(profile)).toEqual(profile);
  });

  test('reads a version 1 profile as having no audience', () => {
    expect(readProfile(version1)).toEqual({ ...validProfile, audience: null });
  });

  test('still checks a version 1 profile', () => {
    expect(() => readProfile({ ...version1, categories: [] })).toThrow();
  });

  test('rejects a document that is no version', () => {
    expect(() => readProfile({ ...validProfile, version: 3 })).toThrow();
  });
});

describe('categoriserOutputSchema', () => {
  const watches = {
    name: 'Watches',
    role: 'core',
    priceRange: { min: 'MRP ₹27,000', max: 'MRP ₹1,75,000' },
    pages: ['https://example-watches.in/collections/watches'],
  };

  test('accepts categories with a price range as shown on the page', () => {
    expect(categoriserOutputSchema.safeParse({ categories: [watches] }).success).toBe(true);
  });

  test('accepts a category with no prices seen', () => {
    const result = categoriserOutputSchema.safeParse({
      categories: [{ ...watches, priceRange: null }],
    });

    expect(result.success).toBe(true);
  });

  test('requires at least one category', () => {
    expect(categoriserOutputSchema.safeParse({ categories: [] }).success).toBe(false);
  });

  test('requires both ends of a price range', () => {
    const result = categoriserOutputSchema.safeParse({
      categories: [{ ...watches, priceRange: { min: 'MRP ₹27,000' } }],
    });

    expect(result.success).toBe(false);
  });

  test('requires the pages a category was seen on', () => {
    const result = categoriserOutputSchema.safeParse({ categories: [{ ...watches, pages: [] }] });

    expect(result.success).toBe(false);
  });

  test('rejects a role outside core and secondary', () => {
    const result = categoriserOutputSchema.safeParse({
      categories: [{ ...watches, role: 'main' }],
    });

    expect(result.success).toBe(false);
  });
});

describe('identitySchema', () => {
  const identity = {
    name: 'Jaipur Watch Company',
    description:
      'Sells automatic, coin and stamp watches, plus straps and accessories, for shoppers in India.',
  };

  test('accepts a name and a short description', () => {
    expect(identitySchema.parse(identity)).toEqual(identity);
  });

  test('requires a name', () => {
    expect(identitySchema.safeParse({ ...identity, name: '  ' }).success).toBe(false);
  });

  test('rejects a description longer than 300 characters', () => {
    expect(identitySchema.safeParse({ ...identity, description: 'a'.repeat(301) }).success).toBe(
      false,
    );
  });
});
