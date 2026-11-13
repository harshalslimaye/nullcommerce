import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { countries } from '../../src/schema/countries';
import { locations } from '../../src/schema/locations';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

let db: Db;
let countryId: string;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);
  const [saved] = await db
    .insert(countries)
    .values({ name: 'India', iso: 'IN', paymentMethodsBasis: 'specific' })
    .returning();
  countryId = saved?.id ?? '';
});

afterAll(() => db.$client.end());

const location = () => ({
  countryId,
  city: 'Testpur',
  region: 'Test State' as string | null,
  postalCode: '440012',
  source: 'test-source',
});

function insertRaw(overrides: Record<string, unknown>) {
  const row = { ...location(), ...overrides };

  return db.execute(sql`
    insert into locations (country_id, city, region, postal_code, source)
    values (${row.countryId}, ${row.city}, ${row.region}, ${row.postalCode}, ${row.source})
  `);
}

describe('locations', () => {
  test('saves and returns a location unchanged, with a generated id', async () => {
    const [saved] = await db.insert(locations).values(location()).returning();

    expect(saved).toMatchObject(location());
    expect(saved?.id).toBeTypeOf('string');
  });

  test('accepts a null region', async () => {
    const [saved] = await db
      .insert(locations)
      .values({ ...location(), region: null })
      .returning();

    expect(saved?.region).toBeNull();
  });

  test('rejects a postal code listed twice in one country', async () => {
    await insertRaw({});

    expect(await violatedConstraint(insertRaw({ city: 'Other' }))).toBe(
      'locations_country_postal_code_key',
    );
  });

  test('accepts the same postal code in two countries', async () => {
    const [other] = await db
      .insert(countries)
      .values({ name: 'Sri Lanka', iso: 'LK', paymentMethodsBasis: 'specific' })
      .returning();

    await insertRaw({});
    await insertRaw({ countryId: other?.id });

    expect(await db.select().from(locations)).toHaveLength(2);
  });

  test.each([
    ['an empty city', { city: ' ' }, 'locations_city_check'],
    ['an empty region', { region: ' ' }, 'locations_region_check'],
    ['an empty postal code', { postalCode: ' ' }, 'locations_postal_code_check'],
    ['an empty source', { source: ' ' }, 'locations_source_check'],
  ])('rejects %s', async (_, overrides, constraint) => {
    expect(await violatedConstraint(insertRaw(overrides))).toBe(constraint);
  });

  test('deletes a country’s locations with the country', async () => {
    await insertRaw({});

    await db.delete(countries).where(eq(countries.id, countryId));

    expect(await db.select().from(locations)).toEqual([]);
  });
});
