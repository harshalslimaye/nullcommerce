import { z } from 'zod';

// What kind of payment a method is. Reports group shoppers by this.
export const paymentMethodTypes = [
  'card',
  'realtime_bank',
  'wallet',
  'bank_transfer',
  'net_banking',
  'cash_on_delivery',
  'bnpl',
  'cash_voucher',
  'invoice',
  'bank_debit',
] as const;

// How a country's list was made: for that country, copied from a generic default, or missing
// because there is no reliable data.
export const paymentMethodsBases = ['specific', 'generic_fallback', 'none'] as const;

// A method's code, the same in every country: a brand such as `upi` or a generic one such as
// `bank_transfer`.
export const paymentMethodCodePattern = /^[a-z0-9]+(_[a-z0-9]+)*$/;

// ISO 3166-1 alpha-2.
export const countryIsoPattern = /^[A-Z]{2}$/;

const code = z.string().regex(paymentMethodCodePattern);
const iso = z.string().regex(countryIsoPattern);
const text = z.string().trim().min(1);

// One candidate way to pay in one country, as the API returns it. The lists are heuristic, not
// market data, and `position` orders them for display only: it is never a weight.
export const paymentMethodSchema = z.strictObject({
  id: z.uuid(),
  country: iso,
  code,
  type: z.enum(paymentMethodTypes),
  // What a shopper looks for on a page, and what reports show.
  label: text,
  // Whether `label` is a logo or name a shopper can confirm. A generic method rarely can be.
  branded: z.boolean(),
  position: z.number().int().min(1),
  source: text,
});

// The seed file that `db:load-payment-methods` loads. `methods` is the one place a method's type and
// label are written, so they cannot differ between countries.
export const paymentMethodsFileSchema = z
  .strictObject({
    source: text,
    note: text,
    methods: z.record(
      code,
      z.strictObject({ type: z.enum(paymentMethodTypes), label: text, branded: z.boolean() }),
    ),
    countries: z.record(
      iso,
      z.strictObject({ basis: z.enum(paymentMethodsBases), methods: z.array(code) }),
    ),
  })
  .superRefine((file, ctx) => {
    for (const [method, { type, branded }] of Object.entries(file.methods)) {
      // Debit and credit stay apart: stores show EMI, bank offers and card restrictions for one and
      // not the other.
      if (type === 'card' && !branded && method !== 'debit_card' && method !== 'credit_card') {
        ctx.addIssue({
          code: 'custom',
          message: 'An unbranded card must be debit_card or credit_card',
          path: ['methods', method],
        });
      }
    }

    for (const [country, { basis, methods }] of Object.entries(file.countries)) {
      const path = ['countries', country, 'methods'];
      for (const method of methods) {
        if (!(method in file.methods)) {
          ctx.addIssue({ code: 'custom', message: `Unknown method '${method}'`, path });
        }
      }
      if (new Set(methods).size !== methods.length) {
        ctx.addIssue({ code: 'custom', message: 'Lists a method twice', path });
      }
      if ((basis === 'none') !== (methods.length === 0)) {
        ctx.addIssue({
          code: 'custom',
          message: "A country has no methods exactly when its basis is 'none'",
          path,
        });
      }
    }
  });

export type PaymentMethodType = (typeof paymentMethodTypes)[number];
export type PaymentMethodsBasis = (typeof paymentMethodsBases)[number];
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;
export type PaymentMethodsFile = z.infer<typeof paymentMethodsFileSchema>;
