import { z } from 'zod';
import { genders, incomeLevels } from './template';

// Who a scan's shoppers are drawn from. Each filter is optional: null means no filter. Only age,
// gender and income are ever filtered; occupation, marital status and children never are, because
// they cut real buyers (expecting parents, hobbyists, gift buyers) instead of explaining them.
// See docs/plans/shopper-audience.md.

export const minAudienceAge = 18;
export const maxAudienceAge = 80;
// The narrowest age range the Audience agent may suggest, so a model's guess about who buys never
// shrinks a store's shoppers to a few years. The merchant may set any range.
export const minSuggestedAgeSpan = 20;

const ageSchema = z
  .strictObject({
    min: z.number().int().min(minAudienceAge).max(maxAudienceAge),
    max: z.number().int().min(minAudienceAge).max(maxAudienceAge),
  })
  .refine(({ min, max }) => min <= max, { message: 'Expected min <= max' });

// At least two levels, next to each other, in order from `low` to `high`. Budgets split each
// category's price range into one band per allowed level, so a single level would give every shopper
// the same band, and a gap would leave part of the range with no shopper.
const incomeLevelsSchema = z
  .array(z.enum(incomeLevels))
  .min(2)
  .refine(
    (levels) => {
      const first = incomeLevels.indexOf(levels[0] ?? 'low');
      return levels.every((level, index) => incomeLevels.indexOf(level) === first + index);
    },
    { message: 'Expected adjacent income levels, from lowest to highest' },
  );

// The filters themselves, as the merchant confirms them (or sets them, in a request).
export const audienceFiltersSchema = z.strictObject({
  age: ageSchema.nullable(),
  // One gender, or null for everyone. Narrowed only when the store itself says who it is for.
  gender: z.enum(genders).nullable(),
  incomeLevels: incomeLevelsSchema.nullable(),
});

// What the Audience agent suggests and the scan saves: the filters, why, and the pages the scan read
// that they are based on.
export const audienceSchema = audienceFiltersSchema
  .extend({
    // One sentence for the merchant, citing what the store shows.
    reason: z.string().trim().min(1).max(300),
    pages: z.array(z.url()),
  })
  .superRefine(({ age }, ctx) => {
    if (age && age.max - age.min < minSuggestedAgeSpan) {
      ctx.addIssue({
        code: 'custom',
        message: `Expected a suggested age range at least ${minSuggestedAgeSpan} years wide`,
        path: ['age'],
      });
    }
  });

// What can be dropped when too few templates match, in the order it is dropped. Gender is never
// dropped, because it is narrowed only when the store itself says who it is for.
export const widenableAudienceFields = ['age', 'incomeLevels'] as const;

// The audience a scan's shoppers were actually drawn from, saved once when they are created: the
// filters used (all null for no filter) and any the draw had to drop because too few templates
// matched. The report says who the shoppers were drawn from with this, not with the suggestion.
export const shopperAudienceSchema = audienceFiltersSchema.extend({
  widened: z.array(z.enum(widenableAudienceFields)),
});

export type AudienceFilters = z.infer<typeof audienceFiltersSchema>;
export type ShopperAudience = z.infer<typeof shopperAudienceSchema>;
export type Audience = z.infer<typeof audienceSchema>;
