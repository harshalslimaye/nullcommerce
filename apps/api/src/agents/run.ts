// Runs the agents for one scan. For now Market and Categoriser, so their answers can be tried
// through POST /scans; the Identity agent joins here later.
import type { CategoriserOutput, Market } from '@nullcommerce/shared';
import type { Availability } from '../lib/availability';
import { createFetchPage } from '../lib/fetch-page';
import { type PriceRange, priceRange } from '../lib/price-range';
import { createCategoriserAgent } from './categoriser';
import type { ModelConfig } from './common';
import { createMarketAgent } from './market';

export type AgentResults = {
  market: Market;
  // Each category with its price range as amounts, worked out in code from the price text the
  // Categoriser copied, which is kept as evidence.
  categories: (Omit<CategoriserOutput['categories'][number], 'priceRange'> & {
    priceRange: PriceRange | null;
    priceText: CategoriserOutput['categories'][number]['priceRange'];
  })[];
};

export type RunAgents = (
  origin: string,
  availability: Extract<Availability, { allowed: true }>,
) => Promise<AgentResults>;

export const createAgentRunner =
  (modelConfig: ModelConfig): RunAgents =>
  async (origin, availability) => {
    // One fetcher per scan, shared by every agent so they share its budget and cache.
    const fetchPage = createFetchPage({
      origin,
      isAllowed: availability.isAllowed,
      crawlDelaySeconds: availability.crawlDelaySeconds,
    });

    const homepage = await fetchPage(`${origin}/`);
    if (!homepage.ok) throw new Error(`Could not read the homepage: ${homepage.reason}`);

    // Independent of each other, so they run together. The fetcher still spaces their requests.
    const [market, categories] = await Promise.all([
      createMarketAgent({ modelConfig, fetchPage })(homepage),
      createCategoriserAgent({ modelConfig, fetchPage })(homepage),
    ]);
    return {
      market,
      categories: categories.map((category) => ({
        ...category,
        priceText: category.priceRange,
        priceRange: priceRange(category.priceRange, market.currency),
      })),
    };
  };
