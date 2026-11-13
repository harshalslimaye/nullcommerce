import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../src';
import {
  countryId,
  countryName,
  loadPaymentMethods,
  paymentMethodId,
} from '../src/load-payment-methods';
import { countries } from '../src/schema/countries';
import { paymentMethods } from '../src/schema/payment-methods';
import { resetTestDb, setupTestDb } from './helpers/test-db';

// Country codes are upper case, which the naming lint rejects as object keys.
const file = (
  entries: [string, { basis: string; methods: string[] }][],
  source = 'test-source',
) => ({
  source,
  note: 'Made up for tests.',
  methods: {
    upi: { type: 'realtime_bank', label: 'UPI', branded: true },
    debit_card: { type: 'card', label: 'Debit card', branded: false },
    credit_card: { type: 'card', label: 'Credit card', branded: false },
  },
  countries: Object.fromEntries(entries),
});

const small = file([
  ['IN', { basis: 'specific', methods: ['upi', 'debit_card', 'credit_card'] }],
  ['KI', { basis: 'generic_fallback', methods: ['debit_card'] }],
  ['AQ', { basis: 'none', methods: [] }],
]);

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

const methodsInOrder = () =>
  db
    .select()
    .from(paymentMethods)
    .orderBy(asc(paymentMethods.countryId), asc(paymentMethods.position));

describe('countryName', () => {
  test('names a country in English', () => {
    expect(countryName('IN')).toBe('India');
  });

  test('fails for a code with no name', () => {
    expect(() => countryName('XX')).toThrow("No country name for 'XX'");
  });
});

// Ids already saved in the development database. Reloading relies on the same input giving the same
// id, so these must never change, whichever UUID library makes them.
describe('saved ids', () => {
  test.each([
    ['AD', '37a237ef-57af-547c-8c03-36cb33ae6776'],
    ['AE', '3ebcb870-92fa-5eba-84b2-ba72a5c76553'],
  ])('gives the saved country id for %s', (iso, id) => {
    expect(countryId(iso)).toBe(id);
  });

  test.each([
    ['GP', 'bank_transfer', '0019b3bc-079b-5052-8733-2528ec72846f'],
    ['MN', 'realtime_bank', '007ada6c-b130-56cc-8ed5-8ff0ef88acff'],
    ['JO', 'credit_card', '0083c583-3bbc-5702-9ff8-5a95e6682702'],
  ])('gives the saved payment method id for %s %s', (iso, code, id) => {
    expect(paymentMethodId(iso, code)).toBe(id);
  });
});

describe('loadPaymentMethods', () => {
  test('loads countries and their methods in order', async () => {
    const report = await loadPaymentMethods(db, small);

    expect(report).toEqual({
      dryRun: false,
      countries: { specific: 1, generic_fallback: 1, none: 1 },
      methods: 4,
      deleted: 0,
    });

    const saved = await db.select().from(countries).orderBy(asc(countries.iso));
    expect(
      saved.map(({ iso, name, paymentMethodsBasis }) => [iso, name, paymentMethodsBasis]),
    ).toEqual([
      ['AQ', 'Antarctica', 'none'],
      ['IN', 'India', 'specific'],
      ['KI', 'Kiribati', 'generic_fallback'],
    ]);

    const india = (await methodsInOrder()).filter((row) => row.countryId === countryId('IN'));
    expect(
      india.map(({ code, type, label, branded, position, source }) => ({
        code,
        type,
        label,
        branded,
        position,
        source,
      })),
    ).toEqual([
      {
        code: 'upi',
        type: 'realtime_bank',
        label: 'UPI',
        branded: true,
        position: 1,
        source: 'test-source',
      },
      {
        code: 'debit_card',
        type: 'card',
        label: 'Debit card',
        branded: false,
        position: 2,
        source: 'test-source',
      },
      {
        code: 'credit_card',
        type: 'card',
        label: 'Credit card',
        branded: false,
        position: 3,
        source: 'test-source',
      },
    ]);
  });

  test('gives rows ids derived from what they are', async () => {
    await loadPaymentMethods(db, small);

    const [upi] = await methodsInOrder();
    expect(upi?.id).toBe(paymentMethodId('IN', 'upi'));
    expect(upi?.countryId).toBe(countryId('IN'));
  });

  test('leaves the tables as they were when run again with the same file', async () => {
    await loadPaymentMethods(db, small);
    const before = await methodsInOrder();

    const report = await loadPaymentMethods(db, small);

    expect(report.deleted).toBe(4);
    expect(report.methods).toBe(4);
    expect(await methodsInOrder()).toEqual(before);
    expect(await db.select().from(countries)).toHaveLength(3);
  });

  test('replaces the methods of the source, and keeps countries dropped from the file', async () => {
    await loadPaymentMethods(db, small);

    await loadPaymentMethods(
      db,
      file([['IN', { basis: 'specific', methods: ['credit_card', 'upi'] }]]),
    );

    expect((await methodsInOrder()).map((row) => [row.code, row.position])).toEqual([
      ['credit_card', 1],
      ['upi', 2],
    ]);
    expect(await db.select().from(countries)).toHaveLength(3);
  });

  test('leaves the methods of other sources alone', async () => {
    await loadPaymentMethods(db, file([['IN', { basis: 'specific', methods: ['upi'] }]], 'other'));

    await loadPaymentMethods(db, file([['KI', { basis: 'generic_fallback', methods: ['upi'] }]]));

    expect((await methodsInOrder()).map((row) => row.source).sort()).toEqual([
      'other',
      'test-source',
    ]);
  });

  test('updates a changed basis', async () => {
    await loadPaymentMethods(db, small);

    await loadPaymentMethods(db, file([['KI', { basis: 'specific', methods: ['debit_card'] }]]));

    const [kiribati] = (await db.select().from(countries)).filter((row) => row.iso === 'KI');
    expect(kiribati?.paymentMethodsBasis).toBe('specific');
  });

  test('writes nothing for an invalid file', async () => {
    const invalid = file([
      ['IN', { basis: 'specific', methods: ['upi'] }],
      ['KI', { basis: 'specific', methods: ['pix'] }],
    ]);

    await expect(loadPaymentMethods(db, invalid)).rejects.toThrow("Unknown method 'pix'");
    expect(await db.select().from(countries)).toEqual([]);
  });

  test('writes nothing for a code with no country name', async () => {
    const unnamed = file([['XX', { basis: 'specific', methods: ['upi'] }]]);

    await expect(loadPaymentMethods(db, unnamed)).rejects.toThrow("No country name for 'XX'");
    expect(await db.select().from(countries)).toEqual([]);
  });

  test('counts without writing in a dry run', async () => {
    const report = await loadPaymentMethods(db, small, { dryRun: true });

    expect(report).toMatchObject({ dryRun: true, methods: 4, deleted: 0 });
    expect(await db.select().from(countries)).toEqual([]);
  });
});
