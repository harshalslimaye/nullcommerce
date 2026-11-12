import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../src';
import { loadLocations, locationId } from '../src/load-locations';
import { countries } from '../src/schema/countries';
import { locations } from '../src/schema/locations';
import { resetTestDb, setupTestDb } from './helpers/test-db';

const city = (name: string, postalCodes: string[]) => ({
  name,
  region: 'Test State',
  postal_codes: postalCodes,
});

// Country codes are upper case, which the naming lint rejects as object keys.
const file = (cities: unknown[], source = 'test-source') => ({
  source,
  note: 'Made up for tests.',
  countries: Object.fromEntries([['IN', { cities }]]),
});

const small = file([city('Testpur', ['440012', '440010']), city('Otherabad', ['560001'])]);

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

const addIndia = (paymentMethodsBasis: 'specific' | 'generic_fallback' = 'specific') =>
  db.insert(countries).values({ name: 'India', iso: 'IN', paymentMethodsBasis }).returning();

const saved = () => db.select().from(locations).orderBy(asc(locations.postalCode));

describe('locationId', () => {
  test('gives the same id for the same country and postal code', () => {
    expect(locationId('IN', '440012')).toBe(locationId('IN', '440012'));
  });

  test('gives different ids for different countries and postal codes', () => {
    expect(locationId('IN', '440012')).not.toBe(locationId('LK', '440012'));
    expect(locationId('IN', '440012')).not.toBe(locationId('IN', '440010'));
  });

  // Ids already saved in the development database. Reloading relies on the same input giving the
  // same id, so these must never change, whichever UUID library makes them.
  test.each([
    ['IN', '502321', '000cf7e4-c540-5263-bb5a-fe6737ea37c9'],
    ['IN', '491222', '000fa012-feca-52f5-9b19-ef306d0eb44d'],
    ['IN', '768003', '0012e972-3154-5390-bbc3-80f77bcd77db'],
  ])('gives the saved id for %s %s', (iso, postalCode, id) => {
    expect(locationId(iso, postalCode)).toBe(id);
  });
});

describe('loadLocations', () => {
  test('loads one row per postal code with its city details', async () => {
    const [india] = await addIndia();

    const report = await loadLocations(db, small);

    expect(report).toEqual({ dryRun: false, countries: 1, cities: 2, locations: 3, deleted: 0 });
    expect(await saved()).toEqual([
      {
        id: locationId('IN', '440010'),
        countryId: india?.id ?? '',
        city: 'Testpur',
        region: 'Test State',
        postalCode: '440010',
        source: 'test-source',
      },
      {
        id: locationId('IN', '440012'),
        countryId: india?.id ?? '',
        city: 'Testpur',
        region: 'Test State',
        postalCode: '440012',
        source: 'test-source',
      },
      {
        id: locationId('IN', '560001'),
        countryId: india?.id ?? '',
        city: 'Otherabad',
        region: 'Test State',
        postalCode: '560001',
        source: 'test-source',
      },
    ]);
  });

  test('leaves the table as it was when run again', async () => {
    await addIndia();
    await loadLocations(db, small);
    const before = await saved();

    const report = await loadLocations(db, small);

    expect(report).toMatchObject({ deleted: 3, locations: 3 });
    expect(await saved()).toEqual(before);
  });

  test('replaces the rows of the file’s source', async () => {
    await addIndia();
    await loadLocations(db, small);

    const report = await loadLocations(db, file([city('Testpur', ['440012'])]));

    expect(report).toMatchObject({ deleted: 3, locations: 1 });
    expect((await saved()).map((row) => row.postalCode)).toEqual(['440012']);
  });

  test('keeps the rows of another source', async () => {
    await addIndia();
    await loadLocations(db, file([city('Testpur', ['440012'])], 'first'));

    await loadLocations(db, file([city('Otherabad', ['560001'])], 'second'));

    expect((await saved()).map((row) => row.source)).toEqual(['first', 'second']);
  });

  test('loads more rows than fit in one batch', async () => {
    await addIndia();
    const codes = Array.from({ length: 1001 }, (_, index) => String(100000 + index));

    const report = await loadLocations(db, file([city('Testpur', codes)]));

    expect(report.locations).toBe(1001);
    expect(await saved()).toHaveLength(1001);
  });

  test('fails and writes nothing when the country is not loaded', async () => {
    await expect(loadLocations(db, small)).rejects.toThrow("Country 'IN' is not loaded");

    expect(await saved()).toEqual([]);
  });

  test('fails and writes nothing when the country has no list made for it', async () => {
    await addIndia('generic_fallback');

    await expect(loadLocations(db, small)).rejects.toThrow(
      "Country 'IN' has no payment methods list made for it",
    );

    expect(await saved()).toEqual([]);
  });

  test('fails and writes nothing for an invalid file', async () => {
    await addIndia();

    await expect(loadLocations(db, file([city('Testpur', ['bad'])]))).rejects.toThrow(
      "Malformed postal code 'bad'",
    );

    expect(await saved()).toEqual([]);
  });

  test('a dry run counts rows and writes nothing', async () => {
    await addIndia();

    const report = await loadLocations(db, small, { dryRun: true });

    expect(report).toEqual({ dryRun: true, countries: 1, cities: 2, locations: 3, deleted: 0 });
    expect(await saved()).toEqual([]);
  });

  test('never changes a country', async () => {
    const before = await addIndia();

    await loadLocations(db, small);

    expect(await db.select().from(countries)).toEqual(before);
  });
});
