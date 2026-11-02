import { describe, expect, test } from 'bun:test';
import { paymentMethodsFileSchema } from '@nullcommerce/shared';
import data from '../../data/payment-methods.json';

const file = paymentMethodsFileSchema.parse(data);
const { countries } = file;

const isos = (basis: string) =>
  Object.entries(countries)
    .filter(([, country]) => country.basis === basis)
    .map(([iso]) => iso);

describe('the payment methods seed file', () => {
  test('passes the file schema', () => {
    expect(paymentMethodsFileSchema.safeParse(data).success).toBe(true);
  });

  test('covers every ISO 3166-1 alpha-2 code', () => {
    expect(Object.keys(countries)).toHaveLength(249);
  });

  test('says it is not market data', () => {
    expect(file.source).toBe('heuristic, unverified');
  });

  test('lists India with UPI first and debit and credit cards apart', () => {
    expect(countries.IN?.methods).toEqual([
      'upi',
      'debit_card',
      'credit_card',
      'cash_on_delivery',
      'net_banking',
      'wallet',
    ]);
  });

  test('keeps each card at its own place', () => {
    expect(countries.JP?.methods.indexOf('credit_card')).toBe(0);
    expect(countries.JP?.methods.indexOf('debit_card')).toBe(3);
  });

  test('gives Cuba, Algeria and Iran a debit card', () => {
    for (const iso of ['CU', 'DZ', 'IR']) {
      expect(countries[iso]?.methods).toContain('debit_card');
    }
  });

  test('lists USSD for Nigeria and Instant EFT for South Africa', () => {
    expect(countries.NG?.methods).toContain('ussd');
    expect(countries.ZA?.methods).toContain('instant_eft');
  });

  test('marks the generic fallback and no-data countries', () => {
    expect(isos('generic_fallback').sort()).toEqual([
      'CC',
      'CX',
      'EH',
      'FM',
      'GW',
      'KI',
      'MH',
      'NF',
      'NR',
      'PN',
      'PW',
      'SH',
      'SJ',
      'TK',
      'TV',
    ]);
    expect(isos('none').sort()).toEqual(['AQ', 'BV', 'GS', 'HM', 'IO', 'KP', 'TF', 'UM']);
  });

  test('uses every method it defines', () => {
    const used = new Set(Object.values(countries).flatMap((country) => country.methods));

    expect(Object.keys(file.methods).filter((code) => !used.has(code))).toEqual([]);
  });
});
