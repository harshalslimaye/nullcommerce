import { z } from 'zod';
import { audienceFiltersSchema } from './audience';
import { locationCountries } from './location';
import { countryIsoPattern, paymentMethodCodePattern } from './payment';
import { templateSchema } from './template';

// How much time a simulated shopper has to browse, as one of four tiers. Each tier is a budget the
// runner enforces: at most `max_pages` page loads, of which at most `max_products_opened` are
// different product pages.
export const browsingTiers = ['quick', 'normal', 'thorough', 'casual'] as const;

export const browsingBudgets = {
  quick: { max_pages: 10, max_products_opened: 5 },
  normal: { max_pages: 20, max_products_opened: 10 },
  thorough: { max_pages: 30, max_products_opened: 15 },
  casual: { max_pages: 50, max_products_opened: 25 },
} as const satisfies Record<BrowsingTier, { max_pages: number; max_products_opened: number }>;

// What a shopper checks before deciding to buy, grouped for reports. Only checks that apply to any
// product: anything about the product itself belongs in the mission's constraints, and payment is
// covered by the payment preference.
export const mustConfirmGroups = {
  pricing_and_availability: ['shipping_cost', 'discount_validity', 'stock_availability'],
  delivery_and_fulfillment: ['delivery_date', 'shipping_method', 'tracking'],
  returns_and_after_sales: ['returns_policy', 'exchange_policy', 'cancellation_policy'],
  trust_and_credibility: ['reviews', 'customer_photos', 'seller_reputation'],
  customer_service: ['customer_support'],
} as const;

export const mustConfirmItems: MustConfirm[] = Object.values(mustConfirmGroups).flat();

// The device a simulated shopper uses. The browser emulates it, so it is never only a label.
export const deviceTypes = ['mobile', 'desktop'] as const;

// A persona's facts are drawn at once, but its prose is written after the response, so each one
// starts loading and ends ready or failed.
export const personaStatuses = ['loading', 'ready', 'failed'] as const;

// How soon a shopper may need the product, in days. Each value is equally likely.
export const neededWithinDays = [2, 3, 5, 7, 14, 30] as const;

export const defaultPersonaCount = 10;
export const maxPersonaCount = 50;
export const maxPastExperienceLength = 400;

const text = z.string().trim().min(1);
const iso = z.string().regex(countryIsoPattern);
const pastExperience = text.max(maxPastExperienceLength);

// Code adds the headings, so a section of a description is only paragraphs and lists.
const markdownHeading = /^ {0,3}#{1,6}(\s|$)/m;
const markdownLinkOrImage = /!?\[[^\]]*\]\([^)]*\)/;
const bareUrl = /\bhttps?:\/\//i;
const htmlTag = /<\/?[a-z][^>]*>/i;

const markdownBody = text.superRefine((value, ctx) => {
  if (markdownHeading.test(value)) {
    ctx.addIssue({ code: 'custom', message: 'Must not contain a heading' });
  }
  if (markdownLinkOrImage.test(value) || bareUrl.test(value)) {
    ctx.addIssue({ code: 'custom', message: 'Must not contain a link or image' });
  }
  if (htmlTag.test(value)) {
    ctx.addIssue({ code: 'custom', message: 'Must not contain HTML' });
  }
});

// Version 1, kept only to read documents saved before version 2. Never written.
const personaV1Schema = z
  .strictObject({
    version: z.literal(1),
    identity: templateSchema
      .pick({
        age: true,
        gender: true,
        occupation: true,
        marital_status: true,
        children: true,
        income_level: true,
      })
      .extend({
        name: text,
        country: iso,
        city: text,
        zip: text,
      }),
    digital_behavior: z.strictObject({
      device_type: z.enum(deviceTypes),
      payment_preference: z.string().regex(paymentMethodCodePattern),
      browsing: z.strictObject({
        max_products_opened: z.number().int().min(1),
        max_pages: z.number().int().min(1),
      }),
    }),
    mission: z.strictObject({
      // The name of one of the scan's categories.
      product_interest: text,
      budget: z
        .strictObject({
          min: z.number().positive(),
          max: z.number().positive(),
          currency: z.string().regex(/^[A-Z]{3}$/),
        })
        .refine(({ min, max }) => min <= max, {
          message: 'Expected min <= max',
          path: ['min'],
        }),
      needed_within_days: z.number().int().min(1),
      product_preferences: z.array(text),
      // Anything about the product itself, such as its size or material.
      constraints: z.array(text),
      must_confirm: z
        .array(z.enum(mustConfirmItems as [MustConfirm, ...MustConfirm[]]))
        .refine((items) => new Set(items).size === items.length, {
          message: 'Lists an item twice',
        }),
    }),
    past_experiences: z.array(pastExperience),
  })
  .superRefine(({ identity }, ctx) => {
    const rules = locationCountries.get(identity.country);
    if (!rules) {
      ctx.addIssue({
        code: 'custom',
        message: 'Not a supported country',
        path: ['identity', 'country'],
      });
    } else if (!rules.postalCodePattern.test(identity.zip)) {
      ctx.addIssue({ code: 'custom', message: 'Malformed zip', path: ['identity', 'zip'] });
    }
  });

// One simulated shopper's facts, saved as a versioned document so the shape can change without a
// migration. Every new persona is written as this version. This checks shape, not how values were chosen: `pickBrowsingBudget`, for example, is
// what keeps the browsing limits to the four tiers. A persona has no email, address or phone
// number, because a shopper never fills in a form with them.
export const personaSchema = z
  .strictObject({
    version: z.literal(2),
    identity: templateSchema
      .pick({
        age: true,
        gender: true,
        occupation: true,
        marital_status: true,
        children: true,
        income_level: true,
      })
      .extend({
        name: text,
        country: iso,
        city: text,
        // The city's state or similar, from the same location row. Null only in a country whose
        // locations have none.
        region: text.nullable(),
        zip: text,
      }),
    digital_behavior: z.strictObject({
      device_type: z.enum(deviceTypes),
      payment_preference: z.string().regex(paymentMethodCodePattern),
      browsing: z.strictObject({
        max_products_opened: z.number().int().min(1),
        max_pages: z.number().int().min(1),
      }),
    }),
    mission: z.strictObject({
      // The name of one of the scan's categories.
      product_interest: text,
      budget: z
        .strictObject({
          min: z.number().positive(),
          max: z.number().positive(),
          currency: z.string().regex(/^[A-Z]{3}$/),
        })
        .refine(({ min, max }) => min <= max, {
          message: 'Expected min <= max',
          path: ['min'],
        }),
      needed_within_days: z.number().int().min(1),
      product_preferences: z.array(text),
      // Anything about the product itself, such as its size or material.
      constraints: z.array(text),
      must_confirm: z
        .array(z.enum(mustConfirmItems as [MustConfirm, ...MustConfirm[]]))
        .refine((items) => new Set(items).size === items.length, {
          message: 'Lists an item twice',
        }),
    }),
    past_experiences: z.array(pastExperience),
  })
  .superRefine(({ identity }, ctx) => {
    const rules = locationCountries.get(identity.country);
    if (!rules) {
      ctx.addIssue({
        code: 'custom',
        message: 'Not a supported country',
        path: ['identity', 'country'],
      });
    } else {
      if (!rules.postalCodePattern.test(identity.zip)) {
        ctx.addIssue({ code: 'custom', message: 'Malformed zip', path: ['identity', 'zip'] });
      }
      if (rules.regionRequired && identity.region === null) {
        ctx.addIssue({ code: 'custom', message: 'Needs a region', path: ['identity', 'region'] });
      }
    }
  });

// A saved persona document as the current version. Version 1 had no region, so it reads as null;
// the rest is unchanged. Throws when the document is neither version.
export function readPersona(document: unknown): Persona {
  const current = personaSchema.safeParse(document);
  if (current.success) return current.data;
  const old = personaV1Schema.parse(document);
  return { ...old, version: 2, identity: { ...old.identity, region: null } };
}

// What the model writes for one shopper. Everything else about the shopper is drawn in code.
export const personaWriterOutputSchema = z.strictObject({
  product_preferences: z.array(text).length(2),
  constraints: z.array(text).length(2),
  past_experiences: z.array(pastExperience).min(1),
  about_you: markdownBody,
  how_you_shop: markdownBody,
});

// The path parameters of fetching one persona. A malformed id is rejected here rather than reaching
// the database, which cannot cast it to a uuid.
export const personaIdParamSchema = z.strictObject({
  id: z.uuid(),
});

// The body of creating a scan's personas. Without a country, the scan's own is used. Without an
// audience, the one the scan suggested is used; one given here replaces it, and a null filter inside
// it means no filter for that field.
export const createPersonasRequestSchema = z.strictObject({
  country: iso.optional(),
  audience: audienceFiltersSchema.optional(),
  count: z.number().int().min(1).max(maxPersonaCount).default(defaultPersonaCount),
});

export type BrowsingTier = (typeof browsingTiers)[number];
export type MustConfirmGroup = keyof typeof mustConfirmGroups;
export type MustConfirm = (typeof mustConfirmGroups)[MustConfirmGroup][number];
export type BrowsingBudget = {
  tier: BrowsingTier;
  max_pages: number;
  max_products_opened: number;
};
export type DeviceType = (typeof deviceTypes)[number];
export type PersonaStatus = (typeof personaStatuses)[number];
export type Persona = z.infer<typeof personaSchema>;
// A persona as drawn in code, before the model writes its preferences, constraints and experiences.
export type PersonaFacts = Omit<Persona, 'mission' | 'past_experiences'> & {
  mission: Omit<Persona['mission'], 'product_preferences' | 'constraints'>;
};
export type PersonaWriterOutput = z.infer<typeof personaWriterOutputSchema>;
export type CreatePersonasRequest = z.infer<typeof createPersonasRequestSchema>;
