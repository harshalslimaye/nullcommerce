import { describe, expect, test } from 'bun:test';
import { locationCountries, locationSchema, locationsFileSchema } from '../../src/schemas/location';

const row = {
  id: '6f1c1f0e-7a55-4c55-9d5a-2a8f2f6c7b10',
  country: 'IN',
  city: 'Testpur',
  region: 'Test State',
  postalCode: '440012',
  source: 'test-source',
};

const city = (overrides: Record<string, unknown> = {}) => ({
  name: 'Testpur',
  region: 'Test State',
  postal_codes: ['440012', '440010'],
  ...overrides,
});

// Country codes are upper case, which the naming lint rejects as object keys.
const file = (cities: unknown[] = [city()], iso = 'IN') => ({
  source: 'test-source',
  note: 'Made up for tests.',
  countries: Object.fromEntries([[iso, { cities }]]),
});

const messages = (input: unknown) => {
  const parsed = locationsFileSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

describe('locationCountries', () => {
  test('supports only India', () => {
    expect([...locationCountries.keys()]).toEqual(['IN']);
  });
});

describe('locationSchema', () => {
  test('accepts a row', () => {
    expect(locationSchema.parse(row)).toEqual(row);
  });

  test('accepts a null region', () => {
    expect(locationSchema.safeParse({ ...row, region: null }).success).toBe(true);
  });

  test.each([
    ['a malformed id', { id: 'not-a-uuid' }],
    ['a malformed country', { country: 'india' }],
    ['an empty city', { city: ' ' }],
    ['an empty region', { region: ' ' }],
    ['an empty postal code', { postalCode: ' ' }],
    ['an empty source', { source: ' ' }],
    ['an unknown field', { population: 100 }],
  ])('rejects %s', (_, overrides) => {
    expect(locationSchema.safeParse({ ...row, ...overrides }).success).toBe(false);
  });
});

describe('locationsFileSchema', () => {
  test('accepts a valid file', () => {
    expect(locationsFileSchema.safeParse(file()).success).toBe(true);
  });

  test('rejects an unsupported country', () => {
    expect(messages(file([city()], 'US'))).toContain('Not a supported country');
  });

  test('rejects a malformed country', () => {
    expect(locationsFileSchema.safeParse(file([city()], 'india')).success).toBe(false);
  });

  test('rejects a country with no cities', () => {
    expect(messages(file([]))).toContain('Has no cities');
  });

  test('rejects a city with no postal codes', () => {
    expect(messages(file([city({ postal_codes: [] })]))).toContain('Has no postal codes');
  });

  test.each([
    ['too short', '44001'],
    ['too long', '4400120'],
    ['starting with zero', '040012'],
    ['not digits', '44OO12'],
  ])('rejects an Indian postal code that is %s', (_, code) => {
    expect(messages(file([city({ postal_codes: [code] })]))).toContain(
      `Malformed postal code '${code}'`,
    );
  });

  test('rejects a null region for India', () => {
    expect(messages(file([city({ region: null })]))).toContain('Needs a region');
  });

  test('rejects a missing region key', () => {
    const { region: _, ...withoutRegion } = city();

    expect(locationsFileSchema.safeParse(file([withoutRegion])).success).toBe(false);
  });

  test('accepts the same city name in two regions', () => {
    const cities = [city(), city({ region: 'Other State', postal_codes: ['560001'] })];

    expect(messages(file(cities))).toEqual([]);
  });

  test('rejects a city listed twice', () => {
    const cities = [city(), city({ postal_codes: ['560001'] })];

    expect(messages(file(cities))).toContain('Lists a city twice');
  });

  test('rejects a postal code repeated in one city', () => {
    expect(messages(file([city({ postal_codes: ['440012', '440012'] })]))).toContain(
      "Lists postal code '440012' twice",
    );
  });

  test('rejects a postal code repeated across two cities', () => {
    const cities = [
      city({ postal_codes: ['440012'] }),
      city({ name: 'Other', postal_codes: ['440012'] }),
    ];

    expect(messages(file(cities))).toContain("Lists postal code '440012' twice");
  });

  test.each([
    ['an empty source', { source: ' ' }],
    ['an empty note', { note: ' ' }],
    ['an unknown field', { extra: true }],
  ])('rejects %s', (_, overrides) => {
    expect(locationsFileSchema.safeParse({ ...file(), ...overrides }).success).toBe(false);
  });

  test('rejects an empty city name', () => {
    expect(locationsFileSchema.safeParse(file([city({ name: ' ' })])).success).toBe(false);
  });
});
