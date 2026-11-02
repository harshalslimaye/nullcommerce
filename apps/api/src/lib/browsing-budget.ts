// Gives a simulated shopper a browsing budget: how much time they have, as a tier. Each shopper's
// tier is picked on its own, with an equal chance for each, so a scan's mix varies from run to run
// and all its shoppers may even share one tier.
import {
  type BrowsingBudget,
  type BrowsingTier,
  browsingBudgets,
  browsingTiers,
} from '@nullcommerce/shared';

// Returns a number in [0, 1), like Math.random. Pass the scan's seeded Faker so one run's draws
// all come from the same seed.
export type Random = () => number;

export function pickBrowsingBudget(random: Random = Math.random): BrowsingBudget {
  const tier = browsingTiers[Math.floor(random() * browsingTiers.length)] as BrowsingTier;
  return { tier, ...browsingBudgets[tier] };
}
