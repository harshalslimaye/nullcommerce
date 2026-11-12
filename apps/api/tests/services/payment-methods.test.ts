import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import type { PaymentMethodFilter } from '@nullcommerce/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createPaymentMethods } from '../../src/services/payment-methods';

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);

  const [india, kiribati] = await db
    .insert(schema.countries)
    .values([
      { name: 'India', iso: 'IN', paymentMethodsBasis: 'specific' },
      { name: 'Kiribati', iso: 'KI', paymentMethodsBasis: 'generic_fallback' },
      { name: 'Antarctica', iso: 'AQ', paymentMethodsBasis: 'none' },
    ])
    .returning();

  const method = (countryId: string, code: string, position: number, branded = false) => ({
    countryId,
    code,
    type: code === 'upi' ? ('realtime_bank' as const) : ('card' as const),
    label: code,
    branded,
    position,
    source: code === 'credit_card' ? 'other' : 'test',
  });

  await db
    .insert(schema.paymentMethods)
    .values([
      method(india?.id ?? '', 'credit_card', 3),
      method(india?.id ?? '', 'upi', 1, true),
      method(india?.id ?? '', 'debit_card', 2),
      method(kiribati?.id ?? '', 'debit_card', 1),
    ]);
});

afterAll(() => db.$client.end());

const list = (filters: PaymentMethodFilter[] = [], page: { top?: number; skip?: number } = {}) =>
  createPaymentMethods(db).list({ filters, top: 100, skip: 0, ...page });

const codes = (rows: { country: string; code: string }[]) =>
  rows.map((row) => `${row.country}:${row.code}`);

describe('createPaymentMethods().list', () => {
  test('returns every method, ordered by country and position, when no filter is given', async () => {
    expect(codes(await list())).toEqual([
      'IN:upi',
      'IN:debit_card',
      'IN:credit_card',
      'KI:debit_card',
    ]);
  });

  test('returns the country ISO code and the saved fields', async () => {
    const [row] = await list();

    expect(row).toMatchObject({
      country: 'IN',
      code: 'upi',
      type: 'realtime_bank',
      label: 'upi',
      branded: true,
      position: 1,
      source: 'test',
    });
    expect(row?.id).toBeTypeOf('string');
    expect(row).not.toHaveProperty('countryId');
  });

  test('filters by country with eq and ne', async () => {
    expect(codes(await list([{ field: 'country', operator: 'eq', value: 'KI' }]))).toEqual([
      'KI:debit_card',
    ]);
    expect(await list([{ field: 'country', operator: 'ne', value: 'KI' }])).toHaveLength(3);
  });

  test('filters by code, type, branded and source', async () => {
    expect(await list([{ field: 'code', operator: 'eq', value: 'debit_card' }])).toHaveLength(2);
    expect(codes(await list([{ field: 'type', operator: 'eq', value: 'realtime_bank' }]))).toEqual([
      'IN:upi',
    ]);
    expect(codes(await list([{ field: 'branded', operator: 'eq', value: true }]))).toEqual([
      'IN:upi',
    ]);
    expect(codes(await list([{ field: 'source', operator: 'eq', value: 'other' }]))).toEqual([
      'IN:credit_card',
    ]);
  });

  test('requires every comparison to hold', async () => {
    const filters: PaymentMethodFilter[] = [
      { field: 'country', operator: 'eq', value: 'IN' },
      { field: 'type', operator: 'eq', value: 'card' },
    ];

    expect(codes(await list(filters))).toEqual(['IN:debit_card', 'IN:credit_card']);
  });

  test('pages with top and skip', async () => {
    expect(codes(await list([], { top: 2, skip: 1 }))).toEqual(['IN:debit_card', 'IN:credit_card']);
  });

  test('throws on a bad top or skip', async () => {
    await expect(list([], { top: 1001 })).rejects.toThrow(RangeError);
    await expect(list([], { skip: -1 })).rejects.toThrow(RangeError);
  });

  test('gives each code one type, label and branded across the table', async () => {
    const seen = new Map<string, string>();
    for (const { code, type, label, branded } of await list()) {
      const value = JSON.stringify({ type, label, branded });
      expect(seen.get(code) ?? value).toBe(value);
      seen.set(code, value);
    }
  });
});

describe('createPaymentMethods().forCountry', () => {
  const forCountry = (iso: string) => createPaymentMethods(db).forCountry(iso);

  test('returns the basis and the methods in position order', async () => {
    const india = await forCountry('IN');

    expect(india.basis).toBe('specific');
    expect(india.methods.map((row) => row.code)).toEqual(['upi', 'debit_card', 'credit_card']);
  });

  test('returns the basis of a generic fallback country', async () => {
    expect((await forCountry('KI')).basis).toBe('generic_fallback');
  });

  test('returns no methods for a country with none', async () => {
    expect(await forCountry('AQ')).toEqual({ basis: 'none', methods: [] });
  });

  test('returns no methods for an unknown country', async () => {
    expect(await forCountry('US')).toEqual({ basis: 'none', methods: [] });
  });

  test('throws on a code that is not an ISO country code', async () => {
    await expect(forCountry('in')).rejects.toThrow(RangeError);
  });
});
