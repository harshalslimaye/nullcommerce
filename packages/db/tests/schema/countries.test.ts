import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { countries } from '../../src/schema/countries';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const country = { name: 'India', iso: 'IN', paymentMethodsBasis: 'specific' } as const;

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

// Inserts through raw SQL so a value the TypeScript enums forbid can still reach the database.
function insertRaw(overrides: Record<string, unknown>) {
  const row = { name: 'India', iso: 'IN', basis: 'specific', ...overrides };

  return db.execute(sql`
    insert into countries (name, iso, payment_methods_basis)
    values (${row.name}, ${row.iso}, ${row.basis})
  `);
}

describe('countries', () => {
  test('saves and returns a country unchanged, with a generated id', async () => {
    const [saved] = await db.insert(countries).values(country).returning();

    expect(saved).toMatchObject(country);
    expect(saved?.id).toBeTypeOf('string');
  });

  test('accepts every basis', async () => {
    for (const [iso, basis] of [
      ['IN', 'specific'],
      ['KI', 'generic_fallback'],
      ['AQ', 'none'],
    ]) {
      expect(await violatedConstraint(insertRaw({ iso, basis }))).toBeUndefined();
    }
  });

  test('rejects a second country with the same ISO code', async () => {
    await insertRaw({});

    expect(await violatedConstraint(insertRaw({ name: 'Also India' }))).toBe('countries_iso_key');
  });

  test('rejects an ISO code that is not two capital letters', async () => {
    for (const iso of ['in', 'IND', 'I', '12']) {
      expect(await violatedConstraint(insertRaw({ iso }))).toBe('countries_iso_check');
    }
  });

  test('rejects a blank name', async () => {
    expect(await violatedConstraint(insertRaw({ name: '  ' }))).toBe('countries_name_check');
  });

  test('rejects an unknown basis', async () => {
    expect(await violatedConstraint(insertRaw({ basis: 'guess' }))).toBe(
      'countries_payment_methods_basis_check',
    );
  });
});
