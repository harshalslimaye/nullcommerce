import { z } from 'zod';
import { audienceSchema } from './audience';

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

const profileFields = {
  // Null when the store does not make it clear; never guessed.
  market: marketSchema,
  categories: z.array(categorySchema).min(1),
};

const requireCurrencyWithPrices = (
  profile: { market: { currency: string | null }; categories: { priceRange: unknown }[] },
  ctx: z.RefinementCtx,
) => {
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
};

// The profile saved on a scan, as one versioned document. Version 2 added `audience`; read any saved
// version with `readProfile`.
export const storeProfileSchema = z
  .object({
    version: z.literal(2),
    ...profileFields,
    // Who the store's shoppers are likely to be, as the Audience agent suggested it; the merchant
    // confirms or changes it before shoppers are created. Null when there was no suggestion, which
    // means no filter.
    audience: audienceSchema.nullable(),
  })
  .superRefine(requireCurrencyWithPrices);

const storeProfileV1Schema = z
  .object({ version: z.literal(1), ...profileFields })
  .superRefine(requireCurrencyWithPrices);

// Any saved profile as the current version. A version 1 profile had no audience, so it reads as
// none.
export function readProfile(document: unknown): StoreProfile {
  const current = storeProfileSchema.safeParse(document);
  if (current.success) return current.data;
  const old = storeProfileV1Schema.parse(document);
  return { ...old, version: 2, audience: null };
}

export type Market = z.infer<typeof marketSchema>;
export type Identity = z.infer<typeof identitySchema>;
export type CategoriserOutput = z.infer<typeof categoriserOutputSchema>;
export type StoreProfile = z.infer<typeof storeProfileSchema>;
// A profile as saved, which may be an older version. Read it with `readProfile`.
export type SavedStoreProfile = StoreProfile | z.infer<typeof storeProfileV1Schema>;
export type CreateScanRequest = z.infer<typeof createScanRequestSchema>;
