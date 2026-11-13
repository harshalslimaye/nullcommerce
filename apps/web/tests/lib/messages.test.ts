import { describe, expect, test } from 'vitest';
import type { Message, Shopper } from '../../src/lib/api';
import {
  durationLabel,
  endCard,
  firstName,
  outcomeBadge,
  pathOf,
  streamItems,
  usageLine,
  visitLine,
  visitStatus,
} from '../../src/lib/messages';
import type { ReadyShopper } from '../../src/lib/shoppers';

const store = 'https://store.example';
let counter = 0;

const message = (fields: Partial<Message> & Pick<Message, 'role' | 'type' | 'text'>): Message => {
  counter += 1;
  return {
    id: `019a0000-0000-7000-8000-${String(counter).padStart(12, '0')}`,
    url: null,
    data: null,
    createdAt: '2026-11-12T10:00:00.000Z',
    screenshots: [],
    ...fields,
  } as Message;
};

const thought = (text: string) => message({ role: 'persona', type: 'info', text });
const action = (kind: string, path = '/') =>
  message({
    role: 'persona',
    type: 'action',
    text: `Did ${kind}`,
    url: `${store}${path}`,
    data: { kind } as Message['data'],
  });
const note = (event: string, extra: object = {}) =>
  message({
    role: 'system',
    type: 'info',
    text: `Note ${event}`,
    data: { event, ...extra } as Message['data'],
  });

const shopper = (fields: Partial<Shopper> = {}): ReadyShopper =>
  ({
    id: 'p1',
    scanId: 's1',
    templateId: null,
    status: 'ready',
    description: 'You are Neha.',
    errorKind: null,
    errorMessage: null,
    failedAt: null,
    visitStatus: null,
    visitOutcome: null,
    visitErrorKind: null,
    visitErrorMessage: null,
    visitStartedAt: null,
    visitFinishedAt: null,
    persona: {
      identity: { name: 'Neha Kulkarni' },
      digital_behavior: { browsing: { max_pages: 20, max_products_opened: 10 } },
    },
    ...fields,
  }) as unknown as ReadyShopper;

describe('firstName', () => {
  test('takes the first word of a name', () => {
    expect(firstName('Neha Kulkarni')).toBe('Neha');
  });
});

describe('durationLabel', () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 12, 10, minutes));

  test.each([
    [0, 'under a minute'],
    [14, '14 min'],
    [60, '1 h'],
    [65, '1 h 5 min'],
  ])('%i minutes is "%s"', (minutes, label) => {
    expect(durationLabel(at(0), at(minutes))).toBe(label);
  });
});

describe('visitStatus', () => {
  test.each([
    [{ visitStatus: null }, 'none', 'Not visited yet'],
    [{ visitStatus: 'queued' }, 'waiting', 'Queued'],
    [{ visitStatus: 'running' }, 'progress', 'Visiting…'],
    [{ visitStatus: 'failed' }, 'brick', 'Stopped early'],
  ] as const)('describes %o', (fields, tone, label) => {
    expect(visitStatus(shopper(fields))).toEqual({ tone, label });
  });

  test('says how long a finished visit took', () => {
    const finished = shopper({
      visitStatus: 'finished',
      visitStartedAt: '2026-11-12T10:00:00.000Z',
      visitFinishedAt: '2026-11-12T10:14:00.000Z',
    });

    expect(visitStatus(finished)).toEqual({ tone: 'stone', label: 'Finished · 14 min' });
  });
});

describe('outcomeBadge', () => {
  test('keeps running out of time apart from not buying', () => {
    expect(outcomeBadge('not_buying')).toMatchObject({ label: 'Not buying', tone: 'terra' });
    expect(outcomeBadge('ran_out_of_time')).toMatchObject({
      label: 'Ran out of time',
      tone: 'stone',
    });
    expect(outcomeBadge('would_buy')).toMatchObject({ label: 'Would buy', tone: 'olive' });
    expect(outcomeBadge(null)).toBeNull();
  });
});

describe('visitLine', () => {
  test('says how a finished visit ended, or where a visit is', () => {
    expect(visitLine(shopper())).toBeNull();
    expect(visitLine(shopper({ visitStatus: 'queued' }))).toEqual({
      label: 'Queued',
      tone: 'stone',
    });
    expect(visitLine(shopper({ visitStatus: 'running' }))).toEqual({
      label: 'Visiting…',
      tone: 'progress',
    });
    expect(
      visitLine(shopper({ visitStatus: 'finished', visitOutcome: 'ran_out_of_time' })),
    ).toEqual({ label: 'Ran out of time', tone: 'stone' });
    expect(visitLine(shopper({ visitStatus: 'failed' }))).toEqual({
      label: 'Stopped early',
      tone: 'brick',
    });
  });
});

describe('usageLine', () => {
  test('shows the limits before the visit ends', () => {
    expect(usageLine(shopper(), [note('started')])).toBe('Up to 20 pages and 10 products');
  });

  test('shows what was used, from the closing note', () => {
    const messages = [note('started'), note('finished', { pagesLoaded: 18, productsOpened: 6 })];

    expect(usageLine(shopper(), messages)).toBe('18 of 20 pages · 6 of 10 products');
  });
});

describe('pathOf', () => {
  test('shows the path and query of a page', () => {
    expect(pathOf(`${store}/search?q=silver+coin`)).toBe('/search?q=silver+coin');
    expect(pathOf(null)).toBeNull();
  });
});

describe('streamItems', () => {
  test('names the shopper only on the first of several thoughts', () => {
    const items = streamItems([thought('One'), thought('Two'), action('search'), thought('Three')]);

    expect(items.map((item) => item.kind === 'thought' && item.showName)).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  test('joins actions in a row with a rail, and picks their icons', () => {
    const items = streamItems([action('search'), action('click'), action('scroll'), thought('Hm')]);

    expect(
      items.map((item) =>
        item.kind === 'action' ? [item.icon, item.railUp, item.railDown] : item.kind,
      ),
    ).toEqual([['search', false, true], ['open', true, true], ['scroll', true, false], 'thought']);
  });

  test('spaces items as the design does', () => {
    const items = streamItems([
      note('started'),
      thought('One'),
      thought('Two'),
      action('search'),
      action('back'),
    ]);

    expect(items.map((item) => item.spaceAbove)).toEqual([0, 24, 10, 12, 0]);
  });

  test('shapes an issue with its product, page and screenshot', () => {
    const shot = { id: 'shot-1', caption: 'Product page' };
    const [item] = streamItems([
      message({
        role: 'persona',
        type: 'content_issue',
        text: 'It says 10 kg for ₹1,000.',
        url: `${store}/products/silver-coin`,
        data: {
          fixable: true,
          product: { name: 'Silver Coin', url: `${store}/products/silver-coin` },
        },
        screenshots: [shot],
      }),
    ]);

    expect(item).toMatchObject({
      kind: 'issue',
      category: 'content',
      path: '/products/silver-coin',
      fixable: true,
      product: 'Silver Coin',
      mayBeOurs: false,
      screenshot: shot,
    });
  });

  test('flags an issue our safety rules may have caused', () => {
    const [item] = streamItems([
      message({
        role: 'persona',
        type: 'ux_issue',
        text: 'The pincode checker did nothing.',
        url: `${store}/products/silver-coin`,
        data: { fixable: true, blockedOnPage: true },
      }),
    ]);

    expect(item).toMatchObject({ kind: 'issue', category: 'navigation', mayBeOurs: true });
  });

  test('tells a safety block from a store error', () => {
    const items = streamItems([
      message({
        role: 'system',
        type: 'error',
        text: 'Blocked adding to cart.',
        data: { reason: 'non_get' } as Message['data'],
      }),
      message({
        role: 'system',
        type: 'error',
        text: 'The page did not load.',
        data: { reason: 'unreachable' } as Message['data'],
      }),
    ]);

    expect(items.map((item) => item.kind === 'note' && item.icon)).toEqual(['lock', 'warning']);
  });

  test('shapes the decision with its reasons', () => {
    const [item] = streamItems([
      message({
        role: 'persona',
        type: 'decision',
        text: 'Not buying.',
        url: `${store}/products/silver-coin`,
        data: {
          outcome: 'not_buying',
          product: { name: 'Silver Coin', url: `${store}/products/silver-coin` },
          reasons: ['Could not trust the weight'],
        },
      }),
    ]);

    expect(item).toMatchObject({
      kind: 'decision',
      outcome: 'not_buying',
      product: 'Silver Coin',
      reasons: ['Could not trust the weight'],
    });
  });
});

describe('endCard', () => {
  test('explains a visit that ran out of time, apart from not buying', () => {
    const card = endCard(shopper({ visitStatus: 'finished', visitOutcome: 'ran_out_of_time' }));

    expect(card?.title).toBe('Ran out of time before deciding');
    expect(card?.text).toContain('not the same as deciding not to buy');
  });

  test('has nothing to add when the shopper decided', () => {
    expect(endCard(shopper({ visitStatus: 'finished', visitOutcome: 'not_buying' }))).toBeNull();
    expect(endCard(shopper({ visitStatus: 'running' }))).toBeNull();
  });
});
