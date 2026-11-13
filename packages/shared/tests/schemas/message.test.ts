import { describe, expect, test } from 'vitest';
import {
  type MessageInput,
  maxMessageTextLength,
  messageSchema,
  messageTypes,
  messageTypesNeedingUrl,
} from '../../src/schemas/message';

const page = 'https://store.example/products/silver-coin';
const product = { name: 'Pure Silver Coin', url: page, price: 1000 };

// One valid message of every kind.
const valid = {
  systemInfo: {
    role: 'system',
    type: 'info',
    text: 'Started on mobile, with time for 20 pages and 10 products.',
    data: { event: 'started' },
  },
  thought: { role: 'persona', type: 'info', text: 'I will search first.' },
  action: {
    role: 'persona',
    type: 'action',
    text: 'Searched for "silver coin".',
    url: 'https://store.example/search?q=silver+coin',
    data: { kind: 'search' },
  },
  contentIssue: {
    role: 'persona',
    type: 'content_issue',
    text: 'It says 10 kg for ₹1,000.',
    url: page,
    data: { fixable: true, product },
  },
  uxIssue: {
    role: 'persona',
    type: 'ux_issue',
    text: 'There is no price filter on my phone.',
    url: 'https://store.example/search?q=silver+coin',
    data: { fixable: true },
  },
  decision: {
    role: 'persona',
    type: 'decision',
    text: 'Not buying: I could not trust the weight.',
    url: page,
    data: { outcome: 'not_buying', product, reasons: ['Could not trust the weight'] },
  },
  error: {
    role: 'system',
    type: 'error',
    text: 'Blocked adding to cart. Simulated shoppers never buy.',
    url: page,
    data: { reason: 'non_get', method: 'POST' },
  },
} satisfies Record<string, MessageInput>;

describe('messageTypesNeedingUrl', () => {
  test('lists only message types', () => {
    for (const type of messageTypesNeedingUrl) expect(messageTypes).toContain(type);
  });
});

describe('messageSchema', () => {
  test.each(Object.entries(valid))('accepts a valid %s message', (_, message) => {
    expect(messageSchema.safeParse(message).success).toBe(true);
  });

  test('saves a missing url and data as null', () => {
    expect(messageSchema.parse(valid.thought)).toEqual({ ...valid.thought, url: null, data: null });
  });

  test('keeps a message unchanged when it is complete', () => {
    expect(messageSchema.parse(valid.decision)).toEqual(valid.decision);
  });

  test.each([
    ['a content issue', valid.contentIssue],
    ['a UX issue', valid.uxIssue],
    ['a decision', valid.decision],
  ])('needs a url for %s', (_, message) => {
    expect(messageSchema.safeParse({ ...message, url: undefined }).success).toBe(false);
    expect(messageSchema.safeParse({ ...message, url: null }).success).toBe(false);
  });

  test('accepts only http and https page urls', () => {
    expect(messageSchema.safeParse({ ...valid.uxIssue, url: 'javascript:alert(1)' }).success).toBe(
      false,
    );
    expect(messageSchema.safeParse({ ...valid.uxIssue, url: '/search' }).success).toBe(false);
  });

  test('takes an error only from system', () => {
    expect(messageSchema.safeParse({ ...valid.error, role: 'persona' }).success).toBe(false);
  });

  test('takes an action, issue or decision only from the shopper', () => {
    for (const message of [valid.action, valid.contentIssue, valid.uxIssue, valid.decision]) {
      expect(messageSchema.safeParse({ ...message, role: 'system' }).success).toBe(false);
    }
  });

  test('tells a thought from a system note by its data', () => {
    expect(messageSchema.safeParse({ ...valid.thought, data: { event: 'started' } }).success).toBe(
      false,
    );
    expect(messageSchema.safeParse({ ...valid.systemInfo, data: null }).success).toBe(false);
  });

  test('lets only code decide running out of time', () => {
    const outOfTime = { ...valid.decision.data, outcome: 'ran_out_of_time' };

    expect(messageSchema.safeParse({ ...valid.decision, data: outOfTime }).success).toBe(false);
  });

  test('needs at least one reason for a decision', () => {
    const noReasons = { ...valid.decision.data, reasons: [] };

    expect(messageSchema.safeParse({ ...valid.decision, data: noReasons }).success).toBe(false);
  });

  test('needs an issue to say whether it is fixable', () => {
    expect(messageSchema.safeParse({ ...valid.contentIssue, data: { product } }).success).toBe(
      false,
    );
  });

  test.each([
    ['empty text', { ...valid.thought, text: '  ' }],
    ['text that is too long', { ...valid.thought, text: 'a'.repeat(maxMessageTextLength + 1) }],
    ['an unknown type', { ...valid.thought, type: 'chat' }],
    ['an unknown field', { ...valid.thought, mood: 'happy' }],
    ['an unknown data field', { ...valid.uxIssue, data: { fixable: true, severity: 'high' } }],
    ['an unknown action', { ...valid.action, data: { kind: 'add_to_cart' } }],
    [
      'a product price of zero',
      { ...valid.contentIssue, data: { fixable: true, product: { ...product, price: 0 } } },
    ],
    ['a lower-case method', { ...valid.error, data: { reason: 'non_get', method: 'post' } }],
    ['a negative page count', { ...valid.systemInfo, data: { event: 'stopped', pagesLoaded: -1 } }],
  ])('rejects %s', (_, message) => {
    expect(messageSchema.safeParse(message).success).toBe(false);
  });
});
