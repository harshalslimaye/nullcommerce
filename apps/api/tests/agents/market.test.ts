import { describe, expect, test } from 'bun:test';
import { MockLanguageModelV4 } from 'ai/test';
import { createFetchPageTool, createMarketAgent } from '../../src/agents/market';
import type { FetchedPage, FetchPage } from '../../src/lib/fetch-page';

const runTool = (tool: ReturnType<typeof createFetchPageTool>, url: string) =>
  tool.execute?.({ url }, { toolCallId: 'call-1', messages: [], context: {} });

describe('createFetchPageTool', () => {
  test('fetches the page the model asks for', async () => {
    const asked: string[] = [];
    const page: FetchedPage = {
      ok: true,
      url: 'https://example-watches.in/pages/contact',
      title: 'Contact',
      text: 'Jaipur, Rajasthan, India',
      links: [],
      likelyNeedsJs: false,
    };
    const tool = createFetchPageTool(async (url) => {
      asked.push(url);
      return page;
    });

    expect(await runTool(tool, '/pages/contact')).toEqual(page);
    expect(asked).toEqual(['/pages/contact']);
  });

  test('returns a refusal to the model instead of throwing', async () => {
    const tool = createFetchPageTool(async () => ({ ok: false, reason: 'blocked_path' }));

    expect(await runTool(tool, '/account')).toEqual({ ok: false, reason: 'blocked_path' });
  });
});

// What the mock model returns for one step.
type LanguageModelV4GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

// One model step that answers with the given object as JSON.
const answer = (output: unknown): LanguageModelV4GenerateResult => ({
  content: [{ type: 'text', text: JSON.stringify(output) }],
  finishReason: { unified: 'stop', raw: 'stop' },
  usage,
  warnings: [],
});

// One model step that asks the fetchPage tool for a page.
const fetchCall = (url: string, id = 'call-1'): LanguageModelV4GenerateResult => ({
  content: [
    { type: 'tool-call', toolCallId: id, toolName: 'fetchPage', input: JSON.stringify({ url }) },
  ],
  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
  usage,
  warnings: [],
});

const homepage: Extract<FetchedPage, { ok: true }> = {
  ok: true,
  url: 'https://example-watches.in/',
  title: 'Example Watches',
  text: 'Automatic watches made in Jaipur. Baagh IV ₹60,000',
  links: [{ url: 'https://example-watches.in/pages/contact', text: 'Contact Us' }],
  likelyNeedsJs: false,
};

const contactPage: FetchedPage = {
  ok: true,
  url: 'https://example-watches.in/pages/contact',
  title: 'Contact',
  text: 'Jaipur, Rajasthan, India. +91 98765 43210',
  links: [],
  likelyNeedsJs: false,
};

const india = { country: 'IN', language: 'en-IN', currency: 'INR' };

// A Market agent on a scripted model, recording every page it asks for.
const setup = (steps: LanguageModelV4GenerateResult[], page: FetchedPage = contactPage) => {
  const model = new MockLanguageModelV4({ doGenerate: steps });
  const asked: string[] = [];
  const fetchPage: FetchPage = async (url) => {
    asked.push(url);
    return page;
  };
  const run = createMarketAgent({ modelConfig: { model }, fetchPage });
  // What the model was sent at each step, as text, to look for the homepage and tool results.
  const sent = () => model.doGenerateCalls.map((call) => JSON.stringify(call.prompt));
  return { run, model, asked, sent };
};

describe('createMarketAgent', () => {
  test('answers from the homepage without fetching anything', async () => {
    const { run, asked, sent } = setup([answer(india)]);

    expect(await run(homepage)).toEqual(india);
    expect(asked).toEqual([]);
    expect(sent()[0]).toContain('Automatic watches made in Jaipur');
    expect(sent()[0]).toContain('Contact Us: https://example-watches.in/pages/contact');
  });

  test('fetches a page the model asks for and passes it back', async () => {
    const { run, asked, sent } = setup([fetchCall('/pages/contact'), answer(india)]);

    expect(await run(homepage)).toEqual(india);
    expect(asked).toEqual(['/pages/contact']);
    expect(sent()[1]).toContain('Jaipur, Rajasthan, India');
  });

  test('passes a refused fetch back to the model as a normal result', async () => {
    const { run, sent } = setup([fetchCall('/account'), answer(india)], {
      ok: false,
      reason: 'blocked_path',
    });

    expect(await run(homepage)).toEqual(india);
    expect(sent()[1]).toContain('blocked_path');
  });

  test('takes the tool away on the last step so the model has to answer', async () => {
    const { run, model, asked } = setup([
      fetchCall('/pages/contact', 'call-1'),
      fetchCall('/pages/about', 'call-2'),
      fetchCall('/pages/shipping', 'call-3'),
      answer(india),
    ]);

    expect(await run(homepage)).toEqual(india);
    expect(asked).toHaveLength(3);
    expect(model.doGenerateCalls).toHaveLength(4);
    expect(model.doGenerateCalls[3]?.tools ?? []).toEqual([]);
  });

  test('accepts null for fields the store does not make clear', async () => {
    const unknown = { country: null, language: 'en', currency: null };
    const { run } = setup([answer(unknown)]);

    expect(await run(homepage)).toEqual(unknown);
  });

  test('throws when the answer does not fit the market schema', async () => {
    const { run } = setup([answer({ country: 'India', language: 'en', currency: 'rupees' })]);

    await expect(run(homepage)).rejects.toThrow();
  });

  test('throws when the model never answers', async () => {
    const { run } = setup([
      fetchCall('/a', 'call-1'),
      fetchCall('/b', 'call-2'),
      fetchCall('/c', 'call-3'),
      fetchCall('/d', 'call-4'),
    ]);

    await expect(run(homepage)).rejects.toThrow();
  });
});
