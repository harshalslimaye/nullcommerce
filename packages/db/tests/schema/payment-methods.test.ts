import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { countries } from '../../src/schema/countries';
import { paymentMethods } from '../../src/schema/payment-methods';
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

const method = () =>
  ({
    countryId,
    code: 'upi',
    type: 'realtime_bank',
    label: 'UPI',
    branded: true,
    position: 1,
    source: 'test-source',
  }) as const;

// Inserts through raw SQL so a value the TypeScript enums forbid can still reach the database.
function insertRaw(overrides: Record<string, unknown>) {
  const row = { ...method(), ...overrides };

  return db.execute(sql`
    insert into payment_methods (country_id, code, type, label, branded, position, source)
    values (${row.countryId}, ${row.code}, ${row.type}, ${row.label}, ${row.branded},
      ${row.position}, ${row.source})
  `);
}

describe('payment_methods', () => {
  test('saves and returns a method unchanged, with a generated id', async () => {
    const [saved] = await db.insert(paymentMethods).values(method()).returning();

    expect(saved).toMatchObject(method());
    expect(saved?.id).toBeTypeOf('string');
  });

  test('rejects a method listed twice in one country', async () => {
    await insertRaw({});

    expect(await violatedConstraint(insertRaw({ position: 2 }))).toBe(
      'payment_methods_country_code_key',
    );
  });

  test('rejects two methods at the same position in one country', async () => {
    await insertRaw({});

    expect(await violatedConstraint(insertRaw({ code: 'debit_card', type: 'card' }))).toBe(
      'payment_methods_country_position_key',
    );
  });

  test('rejects a country that does not exist', async () => {
    expect(
      await violatedConstraint(insertRaw({ countryId: '00000000-0000-0000-0000-000000000000' })),
    ).toBe('payment_methods_country_id_countries_id_fk');
  });

  test('rejects a malformed code', async () => {
    for (const code of ['Apple Pay', 'apple-pay', 'UPI', '_upi']) {
      expect(await violatedConstraint(insertRaw({ code }))).toBe('payment_methods_code_check');
    }
  });

  test('rejects an unknown type', async () => {
    expect(await violatedConstraint(insertRaw({ type: 'crypto' }))).toBe(
      'payment_methods_type_check',
    );
  });

  test('rejects a blank label or source', async () => {
    expect(await violatedConstraint(insertRaw({ label: ' ' }))).toBe('payment_methods_label_check');
    expect(await violatedConstraint(insertRaw({ source: '' }))).toBe(
      'payment_methods_source_check',
    );
  });

  test('rejects a position below 1', async () => {
    expect(await violatedConstraint(insertRaw({ position: 0 }))).toBe(
      'payment_methods_position_check',
    );
  });

  test('deletes a country’s methods with the country', async () => {
    await insertRaw({});

    await db.delete(countries).where(eq(countries.id, countryId));

    expect(await db.select().from(paymentMethods)).toEqual([]);
  });
});
