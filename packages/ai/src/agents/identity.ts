// Names the store and describes it the way a search result would, from what the other agents
// found. It runs last and opens no pages.
import { type Identity, identitySchema, type Market } from '@nullcommerce/shared';
import { generateText, Output } from 'ai';
import type { Homepage, ModelConfig } from '../shared/store-agent-helpers';

// What the model is told. The description feeds persona generation, so it holds only what a
// shopper could know before visiting: nothing they would find out on the store itself.
export const IDENTITY_INSTRUCTIONS = `You write the name and a short description of an online store, as a search result would show them.

Return:
- name: the store's own name as it writes it, e.g. "Jaipur Watch Company". Take it from the page title, logo text or footer. Not the web address, and no tagline.
- description: one or two plain, factual sentences on what the store sells and which country's shoppers it sells to, e.g. "Sells automatic, coin and stamp watches, plus watch straps and accessories, for shoppers in India." At most 300 characters.

Base the description on the categories and market you are given. Leave out:
- prices, discounts and offers
- shipping, returns, payment and other policies
- marketing words such as premium, luxury, best, finest or handcrafted, unless they name the kind of product
- whether a category is core or secondary

If the market's country is unknown, do not name one.`;

export type IdentityInput = {
  homepage: Homepage;
  market: Market;
  // Names only: prices and roles are not something a shopper knows before visiting.
  categoryNames: string[];
};

// What the model is given: the homepage for the name, the facts found so far for the description.
const describeStore = ({ homepage, market, categoryNames }: IdentityInput) =>
  [
    `Homepage: ${homepage.url}`,
    `Title: ${homepage.title}`,
    `Text:\n${homepage.text}`,
    `Categories: ${categoryNames.join(', ')}`,
    `Market: country ${market.country ?? 'unknown'}, language ${market.language ?? 'unknown'}`,
  ].join('\n\n');

// One call, no tools: everything it needs has already been fetched.
export function createIdentityAgent({ modelConfig }: { modelConfig: ModelConfig }) {
  // Throws when the model gives no answer that fits identitySchema; the scan then fails.
  return async (input: IdentityInput): Promise<Identity> => {
    const result = await generateText({
      ...modelConfig,
      instructions: IDENTITY_INSTRUCTIONS,
      prompt: describeStore(input),
      output: Output.object({ schema: identitySchema }),
    });
    return result.output;
  };
}

export type IdentityAgent = ReturnType<typeof createIdentityAgent>;
