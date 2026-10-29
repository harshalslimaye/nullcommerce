// Runs the agents for one scan: Market and Categoriser together, then Identity, which describes
// the store from what they found. For now their answers are tried through POST /scans.
import type { CategoriserOutput, Identity, Market } from '@nullcommerce/shared';
import type { Availability } from '../lib/availability';
import { createFetchPage } from '../lib/fetch-page';
import { type PriceRange, priceRange } from '../lib/price-range';
import { ScanError } from '../lib/scan-error';
import { createCategoriserAgent } from './categoriser';
import type { ModelConfig } from './common';
import { createIdentityAgent } from './identity';
import { createMarketAgent } from './market';

export type AgentResults = {
  identity: Identity;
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
    if (!homepage.ok) {
      throw new ScanError('unreachable', `Could not read the homepage (${homepage.reason}).`);
    }

    // Independent of each other, so they run together. The fetcher still spaces their requests.
    const [market, categories] = await Promise.all([
      createMarketAgent({ modelConfig, fetchPage })(homepage),
      createCategoriserAgent({ modelConfig, fetchPage })(homepage),
    ]);
    // Last, because it describes the store from the market and category names.
    const identity = await createIdentityAgent({ modelConfig })({
      homepage,
      market,
      categoryNames: categories.map((category) => category.name),
    });

    return {
      identity,
      market,
      categories: categories.map((category) => ({
        ...category,
        priceText: category.priceRange,
        priceRange: priceRange(category.priceRange, market.currency),
      })),
    };
  };
