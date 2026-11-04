import { describe, expect, test } from 'bun:test';
import { locationsFileSchema } from '@nullcommerce/shared';
import data from '../../data/locations.json';

const file = locationsFileSchema.parse(data);
const cities = Object.values(file.countries).flatMap((country) => country.cities);

const cityOf = (code: string) =>
  cities
    .filter((city) => city.postal_codes.includes(code))
    .map((city) => `${city.name}, ${city.region}`);

describe('the locations seed file', () => {
  test('passes the file schema', () => {
    expect(locationsFileSchema.safeParse(data).success).toBe(true);
  });

  test('covers only India', () => {
    expect(Object.keys(file.countries)).toEqual(['IN']);
  });

  test('has one row per kept postal code', () => {
    expect(cities.flatMap((city) => city.postal_codes)).toHaveLength(18859);
  });

  test('credits GeoNames and says it changed the data', () => {
    expect(file.source).toBe('geonames');
    expect(file.note).toContain('GeoNames');
    expect(file.note).toContain('CC BY 4.0');
    expect(file.note).toContain('Changed from the original');
  });

  test('says it is not market data', () => {
    expect(file.note).toContain('not market data');
  });

  test('uses the sub-district as the city', () => {
    expect(cityOf('440012')).toEqual(['Nagpur, Maharashtra']);
    expect(cityOf('441122')).toEqual(['Hingna, Maharashtra']);
    expect(cityOf('751001')).toEqual(['Bhubaneswar, Odisha']);
    expect(cityOf('641601')).toEqual(['Tirupur, Tamil Nadu']);
  });

  test('has no placeholder cities', () => {
    const names = new Set(cities.map((city) => city.name.toLowerCase()));

    for (const placeholder of ['na', 'nil', 'cc']) {
      expect(names.has(placeholder)).toBe(false);
    }
  });
});
