// Works out where a store sells, in what language and in what currency. Reads the homepage first
// and fetches a few more pages only when the homepage does not make it clear.
import { type Market, marketSchema } from '@nullcommerce/shared';
import { Output, stepCountIs, ToolLoopAgent, type ToolLoopAgentSettings, tool } from 'ai';
import { z } from 'zod';
import type { FetchedPage, FetchPage } from '../lib/fetch-page';

// What the model is told. The rules mirror marketSchema in @nullcommerce/shared, and "null over a
// guess" matters most: a wrong country gives every simulated shopper the wrong life.
export const MARKET_INSTRUCTIONS = `You work out the market of an online store: the country it sells to, the language its pages are written in, and the currency of its prices.

Return:
- country: ISO 3166-1 alpha-2 code (e.g. IN) of the country the store sells to. Use evidence such as a postal address, a phone number's country code, shipping coverage, or a country domain (.in, .co.uk). Never decide the country from the currency alone.
- language: BCP 47 code (e.g. en-IN, hi-IN) of the language the store's own text is written in. Add the region only when the country is known.
- currency: ISO 4217 code (e.g. INR) of the prices shown. ₹, Rs and INR all mean INR.

Use null for any field the store does not make clear. Never guess.

Start with the homepage you are given. Only if a field is still unclear, fetch a contact, shipping, about or policy page from the homepage's links, at most three pages in total. Do not fetch product, collection, cart or account pages. A fetch may be refused; if so, try another page or answer with what you have.`;

// The agent's only way to open a page, through the scan's fetcher and all of its checks. A refusal
// is returned as it is, so the model reads the reason and tries another page.
export const createFetchPageTool = (fetchPage: FetchPage) =>
  tool({
    description:
      "Fetch one page of this store and return its title, text and links. Use it only for contact, shipping, about or policy pages when the homepage does not make the store's market clear.",
    inputSchema: z.object({
      url: z.string().describe('A page on this store, absolute or relative to its address'),
    }),
    execute: ({ url }) => fetchPage(url),
  });

// Up to three page fetches, then one step to answer.
const MAX_STEPS = 4;

// The model and its options, e.g. from createXaiConfig. The agent never reads env.
export type ModelConfig = Pick<ToolLoopAgentSettings, 'model' | 'providerOptions'>;

export type MarketAgentOptions = {
  modelConfig: ModelConfig;
  // The scan's fetcher, shared with the other agents so they share its budget and cache.
  fetchPage: FetchPage;
};

// The homepage as the model first sees it: its address, title, text and where its links go.
const describeHomepage = (homepage: Extract<FetchedPage, { ok: true }>) =>
  [
    `Homepage: ${homepage.url}`,
    `Title: ${homepage.title}`,
    `Text:\n${homepage.text}`,
    `Links:\n${homepage.links.map((link) => `- ${link.text || '(no text)'}: ${link.url}`).join('\n')}`,
  ].join('\n\n');

export function createMarketAgent({ modelConfig, fetchPage }: MarketAgentOptions) {
  const agent = new ToolLoopAgent({
    ...modelConfig,
    instructions: MARKET_INSTRUCTIONS,
    tools: { fetchPage: createFetchPageTool(fetchPage) },
    stopWhen: stepCountIs(MAX_STEPS),
    // On the last step the tool is taken away, so the model has to answer instead of fetching.
    prepareStep: ({ stepNumber }) =>
      stepNumber >= MAX_STEPS - 1 ? { activeTools: [] } : undefined,
    output: Output.object({ schema: marketSchema }),
  });

  // Throws when the model gives no answer that fits marketSchema; the scan then fails.
  return async (homepage: Extract<FetchedPage, { ok: true }>): Promise<Market> => {
    const result = await agent.generate({ prompt: describeHomepage(homepage) });
    return result.output;
  };
}

export type MarketAgent = ReturnType<typeof createMarketAgent>;
