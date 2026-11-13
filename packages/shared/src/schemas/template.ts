import { z } from 'zod';

export const genders = ['female', 'male'] as const;

export const maritalStatuses = [
  'married',
  'separated',
  'divorced',
  'widowed',
  'never_married',
] as const;

// A relative band, not an amount: it becomes a real budget only once the store's market and price
// ranges are known.
export const incomeLevels = ['low', 'lower_middle', 'middle', 'upper_middle', 'high'] as const;

const age = z.number().int().min(18); // shoppers are adults
const children = z.number().int().min(0);

// The reusable identity behind a simulated shopper: who they are, nothing that depends on a scan
// or a store.
export const templateSchema = z.strictObject({
  age,
  gender: z.enum(genders),
  // The shopper's current or most recent job, as free text: it does not say whether they still
  // work. Null when there is none; the literal "none" is not a second way to say that.
  occupation: z
    .string()
    .trim()
    .min(1)
    .refine((occupation) => occupation !== 'none', { message: 'Use null for no occupation' })
    .nullable(),
  marital_status: z.enum(maritalStatuses),
  children,
  income_level: z.enum(incomeLevels),
  // Where the data came from, e.g. "manual" or the name of a dataset. Free text until the set of
  // sources settles.
  source: z.string().trim().min(1),
});

export type Template = z.infer<typeof templateSchema>;
export type IncomeLevel = (typeof incomeLevels)[number];
