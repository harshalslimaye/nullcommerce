import { describe, expect, test } from 'bun:test';
import type { CategoriserOutput } from '@nullcommerce/shared';
import { MockLanguageModelV4 } from 'ai/test';
import { createCategoriserAgent } from '../../src/agents/categoriser';
import type { FetchedPage, FetchPage } from '../../src/lib/fetch-page';
import type { Homepage } from '../../src/shared/store-agent-helpers';
import { answer, fetchCall, type ModelStep } from '../helpers/mock-model';

const origin = 'https://example-watches.in';

const homepage: Homepage = {
  ok: true,
  url: `${origin}/`,
  title: 'Example Watches',
  text: 'Automatic watches made in Jaipur.',
  links: [
    { url: `${origin}/collections/watches`, text: 'All Watches' },
    { url: `${origin}/collections/straps`, text: 'Straps' },
  ],
  likelyNeedsJs: false,
};

const strapsPage: FetchedPage = {
  ok: true,
  url: `${origin}/collections/straps`,
  title: 'Straps',
  text: 'Leather strap ₹2,500 Steel strap ₹4,000',
  links: [],
  likelyNeedsJs: false,
};

const categories: CategoriserOutput['categories'] = [
  {
    name: 'Watches',
    role: 'core',
    priceRange: { min: 'MRP ₹45,000', max: 'MRP ₹60,000' },
    pages: [`${origin}/collections/watches`],
  },
  {
    name: 'Watch straps',
    role: 'secondary',
    priceRange: { min: '₹2,500', max: '₹4,000' },
    pages: [`${origin}/collections/straps`],
  },
];

// A Categoriser agent on a scripted model, recording every page it asks for.
const setup = (steps: ModelStep[], page: FetchedPage = strapsPage) => {
  const model = new MockLanguageModelV4({ doGenerate: steps });
  const asked: string[] = [];
  const fetchPage: FetchPage = async (url) => {
    asked.push(url);
    return page;
  };
  const run = createCategoriserAgent({ modelConfig: { model }, fetchPage });
  // What the model was sent at each step, as text, to look for the homepage and tool results.
  const sent = () => model.doGenerateCalls.map((call) => JSON.stringify(call.prompt));
  return { run, model, asked, sent };
};

describe('createCategoriserAgent', () => {
  test('answers from the homepage without fetching anything', async () => {
    const { run, asked, sent } = setup([answer({ categories })]);

    expect(await run(homepage)).toEqual(categories);
    expect(asked).toEqual([]);
    expect(sent()[0]).toContain(`Straps: ${origin}/collections/straps`);
  });

  test('fetches collection pages the model asks for and passes them back', async () => {
    const { run, asked, sent } = setup([fetchCall('/collections/straps'), answer({ categories })]);

    expect(await run(homepage)).toEqual(categories);
    expect(asked).toEqual(['/collections/straps']);
    expect(sent()[1]).toContain('Leather strap ₹2,500');
  });

  test('passes a refused fetch back to the model as a normal result', async () => {
    const { run, sent } = setup([fetchCall('/products/baagh'), answer({ categories })], {
      ok: false,
      reason: 'budget_exhausted',
    });

    expect(await run(homepage)).toEqual(categories);
    expect(sent()[1]).toContain('budget_exhausted');
  });

  test('takes the tool away on the last step so the model has to answer', async () => {
    const fetches = Array.from({ length: 9 }, (_, i) =>
      fetchCall(`/collections/c${i}`, `call-${i}`),
    );
    const { run, model, asked } = setup([...fetches, answer({ categories })]);

    expect(await run(homepage)).toEqual(categories);
    expect(asked).toHaveLength(9);
    expect(model.doGenerateCalls).toHaveLength(10);
    expect(model.doGenerateCalls[9]?.tools ?? []).toEqual([]);
  });

  test('throws when no category is found', async () => {
    const { run } = setup([answer({ categories: [] })]);

    await expect(run(homepage)).rejects.toThrow();
  });

  test('throws when a role is not core or secondary', async () => {
    const { run } = setup([answer({ categories: [{ ...categories[0], role: 'main' }] })]);

    await expect(run(homepage)).rejects.toThrow();
  });
});
