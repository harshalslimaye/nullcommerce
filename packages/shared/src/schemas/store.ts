import { z } from 'zod';

// The only input to adding a scan. Only http(s) addresses are accepted; the address is not
// normalised here.
export const createScanRequestSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
});

// The path parameters of fetching one scan. A malformed id is rejected here rather than reaching
// the database, which cannot cast it to a uuid.
export const scanIdParamSchema = z.strictObject({
  id: z.uuid(),
});

export const categoryRoles = ['core', 'secondary'] as const;

// Whole units of the currency (rupees for INR), rounded: the price a shopper pays today for a
// single item, so sale prices count and bundles and gift cards do not. Precise enough for
// shaping simulated shoppers' budgets.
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

// What the Identity agent returns: what a shopper would know about the store before visiting,
// as from a search result. No prices, policies or marketing claims.
export const identitySchema = z.object({
  // The store's own name, e.g. "Jaipur Watch Company"; not its domain or a tagline.
  name: z.string().trim().min(1).max(100),
  // One or two factual sentences on what it sells and for which market.
  description: z.string().trim().min(1).max(300),
});

// A price copied exactly from a store page, e.g. "MRP ₹45,000".
const priceTextSchema = z.string().trim().min(1);

// What the Categoriser agent returns. The range is the lowest and highest price as shown on the
// page; code turns them into amounts later, so the model never converts or does arithmetic.
export const categoriserOutputSchema = z.object({
  categories: z
    .array(
      // Same name and role as a saved category, with the price range still as page text.
      categorySchema.pick({ name: true, role: true }).extend({
        // Null when no prices were seen for the category.
        priceRange: z.object({ min: priceTextSchema, max: priceTextSchema }).nullable(),
        // The pages the category and its prices were seen on.
        pages: z.array(z.url()).min(1),
      }),
    )
    .min(1),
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
export type Identity = z.infer<typeof identitySchema>;
export type CategoriserOutput = z.infer<typeof categoriserOutputSchema>;
export type StoreProfile = z.infer<typeof storeProfileSchema>;
export type CreateScanRequest = z.infer<typeof createScanRequestSchema>;
