// Runs the agents for one scan: Market and Categoriser together, then Identity, which describes
// the store from what they found, and Audience, which suggests who its shoppers are likely to be.
// For now their answers are tried through POST /scans.

import type { Availability, ModelConfig } from '@nullcommerce/ai';
import {
  createAudienceAgent,
  createCategoriserAgent,
  createFetchPage,
  createIdentityAgent,
  createMarketAgent,
  type PriceRange,
  priceRange,
  ScanError,
} from '@nullcommerce/ai';
import type { Audience, CategoriserOutput, Identity, Market } from '@nullcommerce/shared';

export type AgentResults = {
  identity: Identity;
  market: Market;
  // Each category with its price range as amounts, worked out in code from the price text the
  // Categoriser copied, which is kept as evidence.
  categories: (Omit<CategoriserOutput['categories'][number], 'priceRange'> & {
    priceRange: PriceRange | null;
    priceText: CategoriserOutput['categories'][number]['priceRange'];
  })[];
  // Null when the Audience agent failed or gave no valid answer: a suggestion is optional, so it
  // never fails the scan, and shoppers are then drawn with no filter unless the merchant sets one.
  audience: Audience | null;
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
    const priced = categories.map((category) => ({
      ...category,
      priceText: category.priceRange,
      priceRange: priceRange(category.priceRange, market.currency),
    }));

    // Last, because they work from the market and categories. Neither opens a page.
    const [identity, audience] = await Promise.all([
      createIdentityAgent({ modelConfig })({
        homepage,
        market,
        categoryNames: categories.map((category) => category.name),
      }),
      createAudienceAgent({ modelConfig })({ homepage, market, categories: priced }).catch(
        (error: unknown) => {
          console.warn('The Audience agent gave no suggestion', error);
          return null;
        },
      ),
    ]);

    return { identity, market, categories: priced, audience };
  };
