import { describe, expect, test } from 'bun:test';
import { parseLocationFilter } from '../../src/schemas/location-filter';

const filters = (input: string) => {
  const parsed = parseLocationFilter(input);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.filters;
};

const error = (input: string) => {
  const parsed = parseLocationFilter(input);
  return parsed.ok ? undefined : parsed.message;
};

describe('parseLocationFilter', () => {
  test('accepts an empty expression', () => {
    expect(filters('')).toEqual([]);
  });

  test.each([
    ["country eq 'IN'", { field: 'country', operator: 'eq', value: 'IN' }],
    ["country ne 'US'", { field: 'country', operator: 'ne', value: 'US' }],
    ["city eq 'Nagpur'", { field: 'city', operator: 'eq', value: 'Nagpur' }],
    ["city ne 'Nagpur'", { field: 'city', operator: 'ne', value: 'Nagpur' }],
    ["region eq 'Maharashtra'", { field: 'region', operator: 'eq', value: 'Maharashtra' }],
    ["region ne 'Maharashtra'", { field: 'region', operator: 'ne', value: 'Maharashtra' }],
    ['region eq null', { field: 'region', operator: 'eq', value: null }],
    ['region ne null', { field: 'region', operator: 'ne', value: null }],
    ["postalCode eq '440012'", { field: 'postalCode', operator: 'eq', value: '440012' }],
    ["postalCode ne '440012'", { field: 'postalCode', operator: 'ne', value: '440012' }],
    ["source eq 'geonames'", { field: 'source', operator: 'eq', value: 'geonames' }],
    ["source ne 'geonames'", { field: 'source', operator: 'ne', value: 'geonames' }],
  ])('parses %s', (input, expected) => {
    expect(filters(input) as unknown[]).toEqual([expected]);
  });

  test('joins comparisons with and', () => {
    expect(filters("country eq 'IN' and city eq 'Nagpur'")).toEqual([
      { field: 'country', operator: 'eq', value: 'IN' },
      { field: 'city', operator: 'eq', value: 'Nagpur' },
    ]);
  });

  test('keeps an escaped quote in a value', () => {
    expect(filters("city eq 'Port O''Call'")).toEqual([
      { field: 'city', operator: 'eq', value: "Port O'Call" },
    ]);
  });

  test.each([
    ['an unknown property', "population eq '100'", "Unknown property 'population'"],
    ['an operator other than eq and ne', "city gt 'A'", 'Expected one of eq, ne'],
    ['a malformed country', "country eq 'india'", "'country' must be a two-letter ISO code"],
    ['an unquoted city', 'city eq Nagpur', "'city' must be compared"],
    ['an empty city', "city eq ' '", "'city' must be compared"],
    ['a null city', 'city eq null', "'city' must be compared"],
    ['an unquoted region', 'region eq Maharashtra', "'region' must be null or"],
    ['an empty region', "region eq ' '", "'region' must be null or"],
    ['a numeric postal code', 'postalCode eq 440012', "'postalCode' must be compared"],
    ['an empty source', "source eq ' '", "'source' must be compared"],
  ])('rejects %s', (_, input, message) => {
    expect(error(input)).toContain(message);
  });
});
