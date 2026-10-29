// Works out where a store sells, in what language and in what currency. Reads the homepage first
// and fetches a few more pages only when the homepage does not make it clear.

import { type Market, marketSchema } from '@nullcommerce/shared';
import { Output, stepCountIs, ToolLoopAgent } from 'ai';
import type { FetchPage } from '../lib/fetch-page';
import {
  createFetchPageTool,
  describeHomepage,
  type Homepage,
  type ModelConfig,
} from '../shared/store-agent-helpers';

// What the model is told. The rules mirror marketSchema in @nullcommerce/shared, and "null over a
// guess" matters most: a wrong country gives every simulated shopper the wrong life.
export const MARKET_INSTRUCTIONS = `You work out the market of an online store: the country it sells to, the language its pages are written in, and the currency of its prices.

Return:
- country: ISO 3166-1 alpha-2 code (e.g. IN) of the country the store sells to. Use evidence such as a postal address, a phone number's country code, shipping coverage, or a country domain (.in, .co.uk). Never decide the country from the currency alone.
- language: BCP 47 code (e.g. en-IN, hi-IN) of the language the store's own text is written in. Add the region only when the country is known.
- currency: ISO 4217 code (e.g. INR) of the prices shown. ₹, Rs and INR all mean INR.

Use null for any field the store does not make clear. Never guess.

Start with the homepage you are given. Only if a field is still unclear, fetch a contact, shipping, about or policy page from the homepage's links, at most three pages in total. Do not fetch product, collection, cart or account pages. A fetch may be refused; if so, try another page or answer with what you have.`;

const FETCH_PAGE_DESCRIPTION =
  "Fetch one page of this store and return its title, text and links. Use it only for contact, shipping, about or policy pages when the homepage does not make the store's market clear.";

// Up to three page fetches, then one step to answer.
const MAX_STEPS = 4;

export type MarketAgentOptions = {
  modelConfig: ModelConfig;
  // The scan's fetcher, shared with the other agents so they share its budget and cache.
  fetchPage: FetchPage;
};

export function createMarketAgent({ modelConfig, fetchPage }: MarketAgentOptions) {
  const agent = new ToolLoopAgent({
    ...modelConfig,
    instructions: MARKET_INSTRUCTIONS,
    tools: { fetchPage: createFetchPageTool(fetchPage, FETCH_PAGE_DESCRIPTION) },
    stopWhen: stepCountIs(MAX_STEPS),
    // On the last step the tool is taken away, so the model has to answer instead of fetching.
    prepareStep: ({ stepNumber }) =>
      stepNumber >= MAX_STEPS - 1 ? { activeTools: [] } : undefined,
    output: Output.object({ schema: marketSchema }),
  });

  // Throws when the model gives no answer that fits marketSchema; the scan then fails.
  return async (homepage: Homepage): Promise<Market> => {
    const result = await agent.generate({ prompt: describeHomepage(homepage) });
    return result.output;
  };
}

export type MarketAgent = ReturnType<typeof createMarketAgent>;
