// Works out what a store sells, as a shopper would think of it: its categories, which of them
// the store is mainly about, and the prices shown for each.

import { type CategoriserOutput, categoriserOutputSchema } from '@nullcommerce/shared';
import { Output, stepCountIs, ToolLoopAgent } from 'ai';
import type { FetchPage } from '../lib/fetch-page';
import {
  createFetchPageTool,
  describeHomepage,
  type Homepage,
  type ModelConfig,
} from '../shared/store-agent-helpers';

// What the model is told. The range ends are copied, never worked out: code turns them into
// amounts, and a made-up price would mislead every simulated shopper's budget.
export const CATEGORISER_INSTRUCTIONS = `You work out what an online store sells, the way a shopper would describe it.

Return a list of categories. For each:
- name: a short, plain name a shopper would use, e.g. "Watches", "Watch straps", "Shirts".
- role: "core" for what the store is mainly about, "secondary" for add-ons and smaller lines (e.g. straps in a watch store). Most stores have one or two core categories.
- priceRange: the lowest and the highest price you saw for products in this category, on any page you read, including the homepage. Copy each exactly as shown on the page, e.g. { "min": "MRP ₹27,000", "max": "MRP ₹1,75,000" }. Each is one price: when a product shows an old price next to a sale price (often run together, like "MRP ₹50,000MRP ₹45,000"), use the sale price, which is what the shopper pays today; when a product shows a range such as "Rs. 249 - 399", the low end can be the min and the high end the max. Never invent, estimate, round or convert a price. Use null if you saw no prices for the category.
- pages: the addresses of the pages where you saw this category and its prices.

How to group:
- Group by kind of product, not by audience or collection name. "Men's watches", "Women's watches" and "The Baagh Collection" are all "Watches", unless they are clearly different products.
- Leave out pages that are views of the same products rather than a kind of product: sale, bestsellers, new arrivals, gift cards, "shop all", and similar.
- Leave out things the store does not sell, such as blog posts, press pages and services.

How to work:
- Start with the homepage you are given: its links show the store's menu.
- Open collection or category pages to confirm a category and read its prices. Open at most eight pages, and prefer one page per category.
- For every core category, open at least one of its collection pages and take its price range from there, preferably the page that lists all of it (e.g. "All watches"). The homepage shows only a few chosen products, so its prices alone are not enough for a core category.
- Do not open product pages, cart, checkout or account pages. A fetch may be refused; if so, try another page or answer with what you have.`;

const FETCH_PAGE_DESCRIPTION =
  'Fetch one page of this store and return its title, text and links. Use it for collection or category pages, to confirm a category and find its lowest and highest prices.';

// Up to nine page fetches (the instructions ask for eight), then one step to answer.
const MAX_STEPS = 10;

export type CategoriserAgentOptions = {
  modelConfig: ModelConfig;
  // The scan's fetcher, shared with the other agents so they share its budget and cache.
  fetchPage: FetchPage;
};

export function createCategoriserAgent({ modelConfig, fetchPage }: CategoriserAgentOptions) {
  const agent = new ToolLoopAgent({
    ...modelConfig,
    instructions: CATEGORISER_INSTRUCTIONS,
    tools: { fetchPage: createFetchPageTool(fetchPage, FETCH_PAGE_DESCRIPTION) },
    stopWhen: stepCountIs(MAX_STEPS),
    // On the last step the tool is taken away, so the model has to answer instead of fetching.
    prepareStep: ({ stepNumber }) =>
      stepNumber >= MAX_STEPS - 1 ? { activeTools: [] } : undefined,
    output: Output.object({ schema: categoriserOutputSchema }),
  });

  // Throws when the model gives no answer that fits categoriserOutputSchema; the scan then fails.
  return async (homepage: Homepage): Promise<CategoriserOutput['categories']> => {
    const result = await agent.generate({ prompt: describeHomepage(homepage) });
    return result.output.categories;
  };
}

export type CategoriserAgent = ReturnType<typeof createCategoriserAgent>;
