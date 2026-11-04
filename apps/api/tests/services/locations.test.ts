import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import { type LocationFilter, maxTop } from '@nullcommerce/shared';
import { createLocations } from '../../src/services/locations';

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);

  const [india, singapore] = await db
    .insert(schema.countries)
    .values([
      { name: 'India', iso: 'IN', paymentMethodsBasis: 'specific' },
      { name: 'Singapore', iso: 'SG', paymentMethodsBasis: 'specific' },
    ])
    .returning();

  const location = (
    countryId: string,
    city: string,
    region: string | null,
    postalCode: string,
    source = 'test',
  ) => ({ countryId, city, region, postalCode, source });

  await db
    .insert(schema.locations)
    .values([
      location(india?.id ?? '', 'Testpur', 'East', '440012'),
      location(singapore?.id ?? '', 'Singapore', null, '018956'),
      location(india?.id ?? '', 'Testpur', 'East', '440010'),
      location(india?.id ?? '', 'Otherabad', 'West', '560001', 'other'),
    ]);
});

afterAll(() => db.$client.end());

const list = (filters: LocationFilter[] = [], page: { top?: number; skip?: number } = {}) =>
  createLocations(db).list({ filters, top: 100, skip: 0, ...page });

const codes = (rows: { country: string; postalCode: string }[]) =>
  rows.map((row) => `${row.country}:${row.postalCode}`);

describe('createLocations().list', () => {
  test('returns every location, ordered by country, city and postal code', async () => {
    expect(codes(await list())).toEqual(['IN:560001', 'IN:440010', 'IN:440012', 'SG:018956']);
  });

  test('returns the country ISO code and the saved fields', async () => {
    const [row] = await list();

    expect(row).toEqual({
      id: expect.any(String),
      country: 'IN',
      city: 'Otherabad',
      region: 'West',
      postalCode: '560001',
      source: 'other',
    });
  });

  test.each<[string, LocationFilter, string[]]>([
    ['country eq', { field: 'country', operator: 'eq', value: 'SG' }, ['SG:018956']],
    [
      'country ne',
      { field: 'country', operator: 'ne', value: 'SG' },
      ['IN:560001', 'IN:440010', 'IN:440012'],
    ],
    ['city eq', { field: 'city', operator: 'eq', value: 'Otherabad' }, ['IN:560001']],
    ['city ne', { field: 'city', operator: 'ne', value: 'Testpur' }, ['IN:560001', 'SG:018956']],
    ['postalCode eq', { field: 'postalCode', operator: 'eq', value: '440010' }, ['IN:440010']],
    [
      'postalCode ne',
      { field: 'postalCode', operator: 'ne', value: '440010' },
      ['IN:560001', 'IN:440012', 'SG:018956'],
    ],
    ['source eq', { field: 'source', operator: 'eq', value: 'other' }, ['IN:560001']],
    [
      'source ne',
      { field: 'source', operator: 'ne', value: 'other' },
      ['IN:440010', 'IN:440012', 'SG:018956'],
    ],
    ['region eq', { field: 'region', operator: 'eq', value: 'East' }, ['IN:440010', 'IN:440012']],
    [
      'region ne, including a null region',
      { field: 'region', operator: 'ne', value: 'East' },
      ['IN:560001', 'SG:018956'],
    ],
    ['region eq null', { field: 'region', operator: 'eq', value: null }, ['SG:018956']],
    [
      'region ne null',
      { field: 'region', operator: 'ne', value: null },
      ['IN:560001', 'IN:440010', 'IN:440012'],
    ],
  ])('filters by %s', async (_, filter, expected) => {
    expect(codes(await list([filter]))).toEqual(expected);
  });

  test('applies all the comparisons together', async () => {
    const rows = await list([
      { field: 'country', operator: 'eq', value: 'IN' },
      { field: 'city', operator: 'eq', value: 'Testpur' },
      { field: 'postalCode', operator: 'ne', value: '440010' },
    ]);

    expect(codes(rows)).toEqual(['IN:440012']);
  });

  test('pages without overlapping or skipping a location', async () => {
    const first = await list([], { top: 2 });
    const second = await list([], { top: 2, skip: 2 });

    expect(codes([...first, ...second])).toEqual(codes(await list()));
  });

  test.each([
    ['a top above the maximum', { top: maxTop + 1 }],
    ['a negative top', { top: -1 }],
    ['a negative skip', { skip: -1 }],
    ['a fractional skip', { skip: 1.5 }],
  ])('throws for %s', async (_, page) => {
    await expect(list([], page)).rejects.toThrow(RangeError);
  });
});

describe('createLocations().forCountry', () => {
  test('returns a country’s locations in order', async () => {
    expect(codes(await createLocations(db).forCountry('IN'))).toEqual([
      'IN:560001',
      'IN:440010',
      'IN:440012',
    ]);
  });

  test('returns a null region as it is', async () => {
    const [row] = await createLocations(db).forCountry('SG');

    expect(row?.region).toBeNull();
  });

  test('returns an empty list for an unknown country', async () => {
    expect(await createLocations(db).forCountry('US')).toEqual([]);
  });

  test('throws for a malformed ISO code', async () => {
    await expect(createLocations(db).forCountry('india')).rejects.toThrow(RangeError);
  });
});
