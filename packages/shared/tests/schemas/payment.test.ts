import { describe, expect, test } from 'bun:test';
import {
  type PaymentMethod,
  type PaymentMethodsFile,
  paymentMethodSchema,
  paymentMethodsFileSchema,
} from '../../src/schemas/payment';

const validMethod: PaymentMethod = {
  id: '6f1d1c3e-8a52-4a52-9d57-5b6a7f2c9e10',
  country: 'IN',
  code: 'upi',
  type: 'realtime_bank',
  label: 'UPI',
  branded: true,
  position: 1,
  source: 'heuristic, unverified',
};

// Country codes are upper case, which the naming lint rejects as object keys.
const countries = (entries: [string, PaymentMethodsFile['countries'][string]][]) =>
  Object.fromEntries(entries);

const validFile: PaymentMethodsFile = {
  source: 'heuristic, unverified',
  note: 'Candidates only.',
  methods: {
    upi: { type: 'realtime_bank', label: 'UPI', branded: true },
    debit_card: { type: 'card', label: 'Debit card', branded: false },
  },
  countries: countries([
    ['IN', { basis: 'specific', methods: ['upi', 'debit_card'] }],
    ['AQ', { basis: 'none', methods: [] }],
  ]),
};

const withCountry = (iso: string, basis: string, methods: string[]) => ({
  ...validFile,
  countries: Object.fromEntries([[iso, { basis, methods }]]),
});

const fileError = (file: unknown) => {
  const result = paymentMethodsFileSchema.safeParse(file);
  return result.success ? undefined : result.error.issues[0]?.message;
};

describe('paymentMethodSchema', () => {
  test('accepts a complete method', () => {
    expect(paymentMethodSchema.parse(validMethod)).toEqual(validMethod);
  });

  test('rejects an unknown type', () => {
    expect(paymentMethodSchema.safeParse({ ...validMethod, type: 'crypto' }).success).toBe(false);
  });

  test('rejects a malformed code or country', () => {
    expect(paymentMethodSchema.safeParse({ ...validMethod, code: 'Apple Pay' }).success).toBe(
      false,
    );
    expect(paymentMethodSchema.safeParse({ ...validMethod, country: 'in' }).success).toBe(false);
    expect(paymentMethodSchema.safeParse({ ...validMethod, country: 'IND' }).success).toBe(false);
  });

  test('rejects an empty label or source', () => {
    expect(paymentMethodSchema.safeParse({ ...validMethod, label: ' ' }).success).toBe(false);
    expect(paymentMethodSchema.safeParse({ ...validMethod, source: '' }).success).toBe(false);
  });

  test('rejects a position below 1', () => {
    expect(paymentMethodSchema.safeParse({ ...validMethod, position: 0 }).success).toBe(false);
  });
});

describe('paymentMethodsFileSchema', () => {
  test('accepts a valid file', () => {
    expect(paymentMethodsFileSchema.parse(validFile)).toEqual(validFile);
  });

  test('rejects an unknown type or basis', () => {
    const methods = { ...validFile.methods, pix: { type: 'crypto', label: 'Pix', branded: true } };

    expect(fileError({ ...validFile, methods })).toBeDefined();
    expect(fileError(withCountry('IN', 'guess', ['upi']))).toBeDefined();
  });

  test('rejects a malformed method code or country code', () => {
    const methods = { ...validFile.methods, 'Apple Pay': validFile.methods.upi };

    expect(fileError({ ...validFile, methods })).toBeDefined();
    expect(fileError(withCountry('in', 'specific', ['upi']))).toBeDefined();
  });

  test('rejects a country listing an unknown method', () => {
    expect(fileError(withCountry('IN', 'specific', ['pix']))).toBe("Unknown method 'pix'");
  });

  test('rejects a country listing a method twice', () => {
    expect(fileError(withCountry('IN', 'specific', ['upi', 'upi']))).toBe('Lists a method twice');
  });

  test('requires no methods exactly when the basis is none', () => {
    const message = "A country has no methods exactly when its basis is 'none'";

    expect(fileError(withCountry('AQ', 'none', ['upi']))).toBe(message);
    expect(fileError(withCountry('IN', 'specific', []))).toBe(message);
    expect(fileError(withCountry('KI', 'generic_fallback', []))).toBe(message);
  });

  test('rejects an unbranded card other than debit_card or credit_card', () => {
    const methods = { ...validFile.methods, card: { type: 'card', label: 'Card', branded: false } };

    expect(fileError({ ...validFile, methods })).toBe(
      'An unbranded card must be debit_card or credit_card',
    );
  });

  test('accepts a branded card', () => {
    const methods = { ...validFile.methods, mada: { type: 'card', label: 'mada', branded: true } };

    expect(fileError({ ...validFile, methods })).toBeUndefined();
  });

  test('rejects an empty source or label', () => {
    const methods = { upi: { type: 'realtime_bank', label: '', branded: true } };

    expect(fileError({ ...validFile, source: ' ' })).toBeDefined();
    expect(fileError({ ...validFile, methods })).toBeDefined();
  });
});
