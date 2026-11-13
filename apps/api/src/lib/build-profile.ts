// Turns the agents' answers into the store profile saved on the scan, checked against
// storeProfileSchema so only a valid profile is ever saved.
import { type StoreProfile, storeProfileSchema } from '@nullcommerce/shared';
import type { AgentResults } from './run';

// Keeps only what persona generation reads: the market and each category's name, role and price
// range. The copied price text and pages were evidence for the agents' work, not part of the
// profile. Throws when the result breaks the schema (e.g. no categories, or prices without a
// currency); the scan then fails.
export const buildProfile = ({ market, categories, audience }: AgentResults): StoreProfile =>
  storeProfileSchema.parse({
    version: 2,
    market,
    categories: categories.map(({ name, role, priceRange }) => ({ name, role, priceRange })),
    // The Audience agent's suggestion, which the merchant confirms or changes before shoppers are
    // created. Null when there was none.
    audience,
  });
