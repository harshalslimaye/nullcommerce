import { describe, expect, test } from 'bun:test';
import { MockLanguageModelV4 } from 'ai/test';
import { createIdentityAgent } from '../../src/agents/identity';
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

const input = {
  homepage,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categoryNames: ['Watches', 'Watch straps'],
};

const identity = {
  name: 'Jaipur Watch Company',
  description: 'Sells watches and watch straps for shoppers in India.',
};

// An Identity agent on a scripted model, with what the model was sent as text.
const setup = (steps: ModelStep[]) => {
  const model = new MockLanguageModelV4({ doGenerate: steps });
  const run = createIdentityAgent({ modelConfig: { model } });
  const sent = () => model.doGenerateCalls.map((call) => JSON.stringify(call.prompt));
  return { run, model, sent };
};

describe('createIdentityAgent', () => {
  test('returns the name and description', async () => {
    const { run } = setup([answer(identity)]);

    expect(await run(input)).toEqual(identity);
  });

  test('sends the homepage, category names and market in one call, with no tools', async () => {
    const { run, model, sent } = setup([answer(identity)]);

    await run(input);

    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0]?.tools ?? []).toEqual([]);
    expect(sent()[0]).toContain('Made In India Watch Brand | Jaipur Watch Company');
    expect(sent()[0]).toContain('Categories: Watches, Watch straps');
    expect(sent()[0]).toContain('Market: country IN, language en-IN');
  });

  test('says unknown for market fields the store does not make clear', async () => {
    const { run, sent } = setup([answer(identity)]);

    await run({ ...input, market: { country: null, language: null, currency: null } });

    expect(sent()[0]).toContain('Market: country unknown, language unknown');
  });

  test('throws when the name is empty', async () => {
    const { run } = setup([answer({ ...identity, name: '' })]);

    await expect(run(input)).rejects.toThrow();
  });

  test('throws when the description is too long', async () => {
    const { run } = setup([answer({ ...identity, description: 'Sells watches. '.repeat(30) })]);

    await expect(run(input)).rejects.toThrow();
  });
});
