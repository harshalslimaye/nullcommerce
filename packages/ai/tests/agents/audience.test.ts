import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, test } from 'vitest';
import { AUDIENCE_INSTRUCTIONS, createAudienceAgent } from '../../src/agents/audience';
import type { Homepage } from '../../src/shared/store-agent-helpers';
import { answer, type ModelStep } from '../helpers/mock-model';

const homepage: Homepage = {
  ok: true,
  url: 'https://jaipur.watch/',
  title: 'Made In India Watch Brand | Jaipur Watch Company',
  text: 'Automatic watches made in Jaipur.',
  links: [],
  likelyNeedsJs: false,
};

const watchesPage = 'https://jaipur.watch/collections/all-watches';

const input = {
  homepage,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [
    { name: 'Watches', priceRange: { min: 27_000, max: 175_000 }, pages: [watchesPage] },
    { name: 'Gift cards', priceRange: null, pages: ['https://jaipur.watch/gift-cards'] },
  ],
};

const suggestion = {
  age: null,
  gender: null,
  incomeLevels: ['middle', 'upper_middle', 'high'],
  reason: 'Watches cost ₹27,000 to ₹1,75,000, which few low-income households in India buy.',
  pages: [watchesPage],
};

// An Audience agent on a scripted model, with what the model was sent as text.
const setup = (steps: ModelStep[]) => {
  const model = new MockLanguageModelV4({ doGenerate: steps });
  const run = createAudienceAgent({ modelConfig: { model } });
  const sent = () => model.doGenerateCalls.map((call) => JSON.stringify(call.prompt));
  return { run, model, sent };
};

describe('createAudienceAgent', () => {
  test('returns the suggestion', async () => {
    const { run } = setup([answer(suggestion)]);

    expect(await run(input)).toEqual(suggestion);
  });

  test('accepts a suggestion with no filters at all', async () => {
    const none = {
      ...suggestion,
      incomeLevels: null,
      reason: 'Nothing on the store calls for one.',
    };
    const { run } = setup([answer(none)]);

    expect(await run(input)).toEqual(none);
  });

  test('sends the homepage, market and each category with its prices and pages, with no tools', async () => {
    const { run, model, sent } = setup([answer(suggestion)]);

    await run(input);

    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0]?.tools ?? []).toEqual([]);
    expect(sent()[0]).toContain('Made In India Watch Brand | Jaipur Watch Company');
    expect(sent()[0]).toContain('Market: country IN, currency INR');
    expect(sent()[0]).toContain(`- Watches: 27000 to 175000 INR (seen on ${watchesPage})`);
    expect(sent()[0]).toContain('- Gift cards: no prices seen');
  });

  test('drops pages the scan never read', async () => {
    const { run } = setup([
      answer({ ...suggestion, pages: [watchesPage, 'https://elsewhere.example/buyers'] }),
    ]);

    expect((await run(input)).pages).toEqual([watchesPage]);
  });

  test.each([
    ['an age range under 20 years wide', { age: { min: 21, max: 30 } }],
    ['an age under 18', { age: { min: 16, max: 40 } }],
    ['a single income level', { incomeLevels: ['high'] }],
    ['income levels with a gap', { incomeLevels: ['low', 'high'] }],
    ['a gender the templates do not have', { gender: 'other' }],
    ['no reason', { reason: '' }],
  ])('throws for %s', async (_, change) => {
    const { run } = setup([answer({ ...suggestion, ...change })]);

    await expect(run(input)).rejects.toThrow();
  });

  test('tells the model to suggest the age range most buyers fall in', () => {
    expect(AUDIENCE_INSTRUCTIONS).toContain('Suggest the range most of the store');
    expect(AUDIENCE_INSTRUCTIONS).toContain('Start the range at the age check');
  });

  test('keeps gender and income strict', () => {
    expect(AUDIENCE_INSTRUCTIONS).toContain('Never decide it from what a product implies');
    expect(AUDIENCE_INSTRUCTIONS).toContain('Never from the brand');
  });

  test('tells the model the reason’s length limit', () => {
    expect(AUDIENCE_INSTRUCTIONS).toContain('at most 300 characters');
  });
});
