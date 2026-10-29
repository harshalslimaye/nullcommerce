import { z } from 'zod';

// The only input to adding a scan. Only http(s) addresses are accepted; the address is not
// normalised here.
export const createScanRequestSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
});

export const categoryRoles = ['core', 'secondary'] as const;

// Integers in the currency's smallest unit (paise for INR): the price a shopper pays today for a
// single item, so sale prices count and bundles and gift cards do not.
const amount = z.number().int().nonnegative();

const nullableCode = (pattern: RegExp) => z.string().regex(pattern).nullable();

const priceRangeSchema = z
  .object({
    min: amount,
    max: amount,
  })
  .refine(({ min, max }) => min <= max, {
    message: 'Expected min <= max',
  });

export const categorySchema = z.object({
  name: z.string().trim().min(1),
  role: z.enum(categoryRoles),
  priceRange: priceRangeSchema.nullable(),
});

export const marketSchema = z.object({
  country: nullableCode(/^[A-Z]{2}$/), // ISO 3166-1 alpha-2
  language: nullableCode(/^[a-z]{2,3}(-[A-Z]{2})?$/), // BCP 47, e.g. en-IN
  currency: nullableCode(/^[A-Z]{3}$/), // ISO 4217
});

export const storeProfileSchema = z
  .object({
    version: z.literal(1),
    // Null when the store does not make it clear; never guessed.
    market: marketSchema,
    categories: z.array(categorySchema).min(1),
  })
  .superRefine((profile, ctx) => {
    if (
      profile.market.currency === null &&
      profile.categories.some((category) => category.priceRange !== null)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Currency is required when prices are provided',
        path: ['market', 'currency'],
      });
    }
  });

export type Market = z.infer<typeof marketSchema>;
export type StoreProfile = z.infer<typeof storeProfileSchema>;
export type CreateScanRequest = z.infer<typeof createScanRequestSchema>;
