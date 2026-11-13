import type { ActionResult, PageElement, PageView } from '@nullcommerce/sandbox';
import type { Message } from '@nullcommerce/shared';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, test } from 'vitest';
import { createShopperAgent } from '../../src/agents/shopper';
import { ScanError } from '../../src/shared/scan-error';
import type { VisitBrowser, VisitEntry } from '../../src/tools';
import { type ModelStep, say, toolCall } from '../helpers/mock-model';

const origin = 'https://coins.example';

type PageSpec = { title: string; isProduct?: boolean; elements?: PageElement[]; text?: string };

const pages: Record<string, PageSpec> = {
  '/': {
    title: 'Coin Shop',
    elements: [
      { ref: 1, kind: 'link', name: 'Silver coins', href: `${origin}/collections/silver` },
      { ref: 2, kind: 'input', name: 'Search', isSearchBox: true },
      { ref: 3, kind: 'link', name: 'Cart', href: `${origin}/cart` },
    ],
  },
  '/collections/silver': {
    title: 'Silver coins',
    elements: [{ ref: 4, kind: 'link', name: 'Silver Coin 10 g', href: `${origin}/products/coin` }],
  },
  '/products/coin': {
    title: 'Silver Coin 10 g',
    isProduct: true,
    text: 'Silver coin, 10 kg. ₹1,000',
  },
  '/search': { title: 'Search results' },
};

// A browser that serves the pages above, counts pages and products, and keeps a screenshot of
// every page it shows, like the real one.
function fakeBrowser(limits = { maxPages: 10, maxProductsOpened: 5 }) {
  let pagesLoaded = 0;
  const products = new Set<string>();
  const shots: { id: string; url: string }[] = [];
  const blockedPages = new Set<string>();
  const history: PageView[] = [];
  const exhausted = () =>
    pagesLoaded >= limits.maxPages || products.size >= limits.maxProductsOpened;

  const show = (view: PageView): ActionResult => {
    const shot = { id: `shot-${shots.length + 1}`, url: view.url };
    shots.push(shot);
    return { ok: true, view, screenshot: shot, blocked: [] };
  };

  const load = async (address: string): Promise<ActionResult> => {
    if (exhausted()) return { ok: false, refusal: 'budget_exhausted', blocked: [] };
    const url = new URL(address, origin);
    if (url.pathname === '/cart') {
      return { ok: false, refusal: 'blocked', blockReason: 'blocked_path', blocked: [] };
    }
    const spec = pages[url.pathname];
    if (!spec) return { ok: false, refusal: 'unreachable', blocked: [] };
    pagesLoaded += 1;
    const view: PageView = {
      url: url.href,
      title: spec.title,
      text: spec.text ?? `${spec.title} page`,
      elements: spec.elements ?? [],
      isProduct: spec.isProduct ?? false,
    };
    if (view.isProduct) products.add(url.pathname);
    history.push(view);
    return show(view);
  };

  const current = () => history.at(-1);

  const browser = {
    open: load,
    click: async (ref: number) => {
      const element = current()?.elements.find((item) => item.ref === ref);
      if (!element?.href) return { ok: false, refusal: 'no_such_element', blocked: [] };
      return load(element.href);
    },
    search: async (words: string) => load(`/search?q=${encodeURIComponent(words)}`),
    checkDelivery: async () => ({ ok: false, refusal: 'not_a_postal_code_box', blocked: [] }),
    choose: async () => ({ ok: false, refusal: 'not_a_choice', blocked: [] }),
    scroll: async () => show(current() as PageView),
    back: async () => {
      if (exhausted()) return { ok: false, refusal: 'budget_exhausted', blocked: [] };
      if (history.length < 2) return { ok: false, refusal: 'no_history', blocked: [] };
      history.pop();
      return show(current() as PageView);
    },
    latestScreenshotOf: (url: string) => shots.findLast((shot) => shot.url === url) ?? null,
    blockedOn: (url: string) => blockedPages.has(url),
    usage: () => ({ pagesLoaded, productsOpened: products.size, exhausted: exhausted() }),
  } as unknown as VisitBrowser;

  return { browser, blockOn: (path: string) => blockedPages.add(`${origin}${path}`) };
}

// A visit on a scripted model, recording every message saved and how they were grouped.
async function visit(
  steps: ModelStep[],
  options: { limits?: { maxPages: number; maxProductsOpened: number }; maxSteps?: number } = {},
) {
  const limits = options.limits ?? { maxPages: 10, maxProductsOpened: 5 };
  const { browser, blockOn } = fakeBrowser(limits);
  blockOn('/products/coin');
  const model = new MockLanguageModelV4({ doGenerate: steps });
  const saves: VisitEntry[][] = [];
  const run = createShopperAgent({ modelConfig: { model }, maxSteps: options.maxSteps });
  const result = await run({
    browser,
    record: async (saved) => {
      saves.push(saved);
    },
    origin,
    description: 'You are Neha, looking for a silver coin under ₹2,000.',
    limits,
  });
  const entries = saves.flat();
  const messages = entries.map((entry) => entry.message);
  const sent = () => model.doGenerateCalls.map((call) => JSON.stringify(call.prompt));
  return { result, saves, entries, messages, sent, model };
}

const browse = [
  toolCall('click', { ref: 1, thought: 'Silver coins is what I came for.' }, 'c1'),
  toolCall('click', { ref: 4 }, 'c2'),
];

const decideNotBuying = toolCall(
  'decide',
  {
    outcome: 'not_buying',
    text: 'I can’t trust a coin that says 10 kg for ₹1,000.',
    page_url: `${origin}/products/coin`,
    product: { name: 'Silver Coin 10 g', url: `${origin}/products/coin`, price: 1000 },
    reasons: ['The weight is wrong, so I don’t trust the listing'],
  },
  'd1',
);

// Each message as a short label, to check the order of a visit.
const label = (message: Message) => {
  if (message.type !== 'info') return message.type;
  return message.role === 'system' ? `note:${message.data.event}` : 'thought';
};
const summary = (messages: Message[]) => messages.map(label);

describe('createShopperAgent', () => {
  test('makes the persona the system prompt and starts on the homepage', async () => {
    const { messages, sent, model } = await visit([...browse, decideNotBuying]);

    expect(messages[0]).toMatchObject({ role: 'system', data: { event: 'started' } });
    expect(messages[1]).toMatchObject({
      type: 'action',
      text: 'Opened the homepage',
      url: `${origin}/`,
    });
    const [system, ...rest] = model.doGenerateCalls[0]?.prompt ?? [];
    // The persona is the system prompt, followed by the rules of the visit.
    expect(system?.role).toBe('system');
    expect(system?.content).toMatch(/^You are Neha[\s\S]*# How this visit works/);
    expect(JSON.stringify(rest)).not.toContain('You are Neha');
    expect(sent()[0]).toContain(`PAGE ${origin}/`);
    expect(sent()[0]).toContain('[2] search box \\"Search\\"');
  });

  test('saves each thought with its action, in order, written by code', async () => {
    const { saves, messages, result } = await visit([...browse, decideNotBuying]);

    // The thought and its action are saved together, in one write.
    expect(saves[2]?.map((entry) => entry.message.type)).toEqual(['info', 'action']);
    expect(messages[2]).toMatchObject({
      role: 'persona',
      type: 'info',
      text: 'Silver coins is what I came for.',
    });
    expect(messages[3]).toMatchObject({
      type: 'action',
      text: 'Clicked “Silver coins”',
      url: `${origin}/collections/silver`,
      data: { kind: 'click' },
    });
    expect(summary(messages)).toEqual([
      'note:started',
      'action',
      'thought',
      'action',
      'action',
      'decision',
      'note:finished',
    ]);
    expect(result).toEqual({ outcome: 'not_buying', pagesLoaded: 3, productsOpened: 1 });
  });

  test('backs a decision with the product page and its screenshot', async () => {
    const { entries } = await visit([...browse, decideNotBuying]);
    const decision = entries.find((entry) => entry.message.type === 'decision');

    expect(decision?.message).toMatchObject({
      url: `${origin}/products/coin`,
      data: {
        outcome: 'not_buying',
        product: { name: 'Silver Coin 10 g', url: `${origin}/products/coin`, price: 1000 },
        reasons: ['The weight is wrong, so I don’t trust the listing'],
      },
    });
    expect(decision?.screenshots).toEqual([{ id: 'shot-3', caption: 'Silver Coin 10 g' }]);
  });

  test('ends with a closing note that counts what the shopper used', async () => {
    const { messages } = await visit([...browse, decideNotBuying]);

    expect(messages.at(-1)).toMatchObject({
      role: 'system',
      type: 'info',
      data: { event: 'finished', pagesLoaded: 3, productsOpened: 1 },
    });
  });

  test('refuses an issue about a page the shopper never opened', async () => {
    const { messages, sent } = await visit([
      toolCall('report_issue', {
        category: 'content',
        text: 'The weight is wrong.',
        page_url: `${origin}/products/other`,
        fixable: true,
      }),
      ...browse,
      decideNotBuying,
    ]);

    expect(messages.some((message) => message.type === 'content_issue')).toBe(false);
    expect(sent()[1]).toContain('Not saved: you can only report problems on pages you have opened');
  });

  test('saves an issue with its screenshot, and flags one our rules may have caused', async () => {
    const { entries } = await visit([
      ...browse,
      toolCall('report_issue', {
        category: 'content',
        text: 'It says 10 kg, but it is a 10 g coin.',
        page_url: `${origin}/products/coin#details`,
        fixable: true,
        product: { name: 'Silver Coin 10 g', url: `${origin}/products/coin` },
      }),
      decideNotBuying,
    ]);
    const issue = entries.find((entry) => entry.message.type === 'content_issue');

    expect(issue?.message).toMatchObject({
      role: 'persona',
      url: `${origin}/products/coin`,
      data: {
        fixable: true,
        product: { name: 'Silver Coin 10 g', url: `${origin}/products/coin` },
        blockedOnPage: true,
      },
    });
    expect(issue?.screenshots).toEqual([{ id: 'shot-3', caption: 'Silver Coin 10 g' }]);
  });

  test('will not let the shopper buy a product whose page it never opened', async () => {
    const wouldBuyUnseen = toolCall('decide', {
      outcome: 'would_buy',
      text: 'I’ll take it.',
      page_url: `${origin}/collections/silver`,
      product: { name: 'Silver Coin 10 g', url: `${origin}/products/coin` },
      reasons: ['Good price'],
    });
    const { messages, sent, result } = await visit([
      browse[0] as ModelStep,
      wouldBuyUnseen,
      browse[1] as ModelStep,
      decideNotBuying,
    ]);

    expect(sent()[2]).toContain('Not saved: the product must be a product page you have opened');
    expect(messages.filter((message) => message.type === 'decision')).toHaveLength(1);
    expect(result.outcome).toBe('not_buying');
  });

  test('notes what our safety rules blocked, as a system message', async () => {
    const { messages, sent } = await visit([
      toolCall('click', { ref: 3, thought: 'Let me see the cart.' }),
      ...browse,
      decideNotBuying,
    ]);

    expect(messages[2]).toMatchObject({
      role: 'persona',
      type: 'info',
      text: 'Let me see the cart.',
    });
    expect(messages[3]).toMatchObject({
      role: 'system',
      type: 'error',
      url: `${origin}/`,
      data: { reason: 'blocked_path' },
    });
    expect(sent()[1]).toContain('blocked by our safety rules');
  });

  test('saves nothing for a call that did nothing, and says why', async () => {
    const { messages, sent } = await visit([
      toolCall('click', { ref: 99, thought: 'Hmm.' }),
      ...browse,
      decideNotBuying,
    ]);

    expect(messages.filter((message) => message.text === 'Hmm.')).toEqual([]);
    expect(sent()[1]).toContain('There is no element with that number');
  });

  test('runs out of time when a page is refused at the limit, never deciding not to buy', async () => {
    const { messages, result, model } = await visit(
      [
        ...browse,
        toolCall('back', { thought: 'Let me look at the others.' }),
        say('I had to stop there; I liked the coin but never checked delivery.'),
      ],
      { limits: { maxPages: 3, maxProductsOpened: 5 } },
    );

    expect(result).toEqual({ outcome: 'ran_out_of_time', pagesLoaded: 3, productsOpened: 1 });
    expect(summary(messages)).toEqual([
      'note:started',
      'action',
      'thought',
      'action',
      'action',
      'thought',
      'thought',
      'note:ran_out_of_time',
    ]);
    expect(messages.at(-2)?.text).toContain('never checked delivery');
    // After time runs out the shopper can only report issues, then not even that.
    const lastCall = model.doGenerateCalls.at(-1);
    expect(lastCall?.tools?.map((item) => item.name)).toEqual(['report_issue']);
  });

  test('is stopped at the step limit without a decision', async () => {
    const { result, messages } = await visit(
      [
        toolCall('scroll', { direction: 'down' }, 's1'),
        toolCall('scroll', { direction: 'down' }, 's2'),
        toolCall('scroll', { direction: 'down' }, 's3'),
      ],
      { maxSteps: 3 },
    );

    expect(result.outcome).toBe('stopped');
    expect(messages.at(-1)).toMatchObject({ data: { event: 'stopped' } });
  });

  test('fails the visit when the homepage cannot be opened', async () => {
    const model = new MockLanguageModelV4({ doGenerate: [] });
    const run = createShopperAgent({ modelConfig: { model } });
    const { browser } = fakeBrowser();
    const broken = {
      ...browser,
      open: async () => ({ ok: false, refusal: 'unreachable', blocked: [] }),
    };

    await expect(
      run({
        browser: broken as unknown as VisitBrowser,
        record: async () => undefined,
        origin,
        description: 'You are Neha.',
        limits: { maxPages: 10, maxProductsOpened: 5 },
      }),
    ).rejects.toThrow(ScanError);
  });
});
