import { describe, expect, test } from 'bun:test';
import type { PersonaFacts, PersonaWriterOutput } from '@nullcommerce/shared';
import { buildPersona } from '../../src/lib/description';

const facts = (identity: Partial<PersonaFacts['identity']> = {}): PersonaFacts => ({
  version: 2,
  identity: {
    name: 'Test Shopper',
    age: 34,
    gender: 'female',
    occupation: 'Registered nurses',
    marital_status: 'married',
    children: 1,
    income_level: 'upper_middle',
    country: 'IN',
    city: 'Testpur',
    region: 'Test State',
    zip: '411001',
    ...identity,
  },
  digital_behavior: {
    device_type: 'mobile',
    payment_preference: 'upi',
    browsing: { max_products_opened: 10, max_pages: 20 },
  },
  mission: {
    product_interest: 'Luggage',
    budget: { min: 4000, max: 8000, currency: 'INR' },
    needed_within_days: 5,
    must_confirm: ['delivery_date', 'reviews', 'returns_policy'],
  },
});

const output: PersonaWriterOutput = {
  product_preferences: ['Lightweight', 'Durable wheels'],
  constraints: ['Must state its outside dimensions', 'Must have a lock'],
  past_experiences: ['Ordered shoes that looked different.'],
  about_you: 'You have been let down by photos.',
  how_you_shop: '- You search first.\n- You compare two or three options.',
};

const description = (identity: Partial<PersonaFacts['identity']> = {}) =>
  buildPersona(facts(identity), output).description;

describe('buildPersona', () => {
  test('adds what the model wrote to the facts', () => {
    const { persona } = buildPersona(facts(), output);

    expect(persona).toEqual({
      ...facts(),
      mission: {
        ...facts().mission,
        product_preferences: output.product_preferences,
        constraints: output.constraints,
      },
      past_experiences: output.past_experiences,
    });
  });

  test('keeps the occupation phrase out of the document', () => {
    const { persona } = buildPersona(facts(), output);

    expect(persona.identity.occupation).toBe('Registered nurses');
    expect(JSON.stringify(persona)).not.toContain('registered nurse');
  });

  test('writes the description as Markdown, in a fixed order', () => {
    expect(description()).toBe(
      [
        "You are Test Shopper, a 34-year-old registered nurse living in Testpur, Test State (411001). You're married with one child, and your household income is upper middle. You shop online on your phone. You are not an assistant and not a tester.",
        '## About you',
        'You have been let down by photos.',
        '## How you shop',
        '- You search first.\n- You compare two or three options.',
      ].join('\n\n'),
    );
  });

  test('has no front matter', () => {
    expect(description().startsWith('---')).toBe(false);
  });

  test.each([
    [18, 'an 18-year-old'],
    [34, 'a 34-year-old'],
    [80, 'an 80-year-old'],
  ])('writes age %i as "%s"', (age, phrase) => {
    expect(description({ age })).toContain(`, ${phrase} registered nurse`);
  });

  test.each([
    ['married', "You're married"],
    ['separated', "You're separated"],
    ['divorced', "You're divorced"],
    ['widowed', "You're widowed"],
    ['never_married', "You're single"],
  ] as const)('describes %s', (maritalStatus, phrase) => {
    expect(description({ marital_status: maritalStatus })).toContain(phrase);
  });

  test.each([
    [0, 'with no children'],
    [1, 'with one child'],
    [3, 'with 3 children'],
  ])('describes %i children', (children, phrase) => {
    expect(description({ children })).toContain(phrase);
  });

  test.each([
    ['low', 'income is low.'],
    ['lower_middle', 'income is lower middle.'],
    ['middle', 'income is middle.'],
    ['upper_middle', 'income is upper middle.'],
    ['high', 'income is high.'],
  ] as const)('describes %s income', (incomeLevel, phrase) => {
    expect(description({ income_level: incomeLevel })).toContain(phrase);
  });

  test('describes a desktop shopper', () => {
    const desktop = facts();
    desktop.digital_behavior.device_type = 'desktop';

    expect(buildPersona(desktop, output).description).toContain('on your computer');
  });

  test('throws when the result breaks personaSchema', () => {
    expect(() => buildPersona(facts({ zip: 'bad' }), output)).toThrow();
  });
});
