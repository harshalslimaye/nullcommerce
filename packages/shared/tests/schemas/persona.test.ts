import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  browsingBudgets,
  browsingTiers,
  createPersonasRequestSchema,
  defaultPersonaCount,
  maxPersonaCount,
  mustConfirmGroups,
  mustConfirmItems,
  personaSchema,
  personaWriterOutputSchema,
  readPersona,
} from '../../src/schemas/persona';

describe('mustConfirmItems', () => {
  test('lists every item of every group, in group order', () => {
    expect(mustConfirmItems).toEqual(Object.values(mustConfirmGroups).flat());
  });

  test('has no item twice', () => {
    expect(new Set(mustConfirmItems).size).toBe(mustConfirmItems.length);
  });

  test('has 13 items in 5 groups', () => {
    expect(mustConfirmItems).toHaveLength(13);
    expect(Object.keys(mustConfirmGroups)).toHaveLength(5);
  });
});

describe('browsingBudgets', () => {
  test('has a budget for every tier', () => {
    expect(Object.keys(browsingBudgets)).toEqual([...browsingTiers]);
  });

  test.each(browsingTiers)('%s allows no more products than pages', (tier) => {
    const budget = browsingBudgets[tier];

    expect(budget.max_products_opened).toBeLessThanOrEqual(budget.max_pages);
  });

  test('gives each tier more time than the one before', () => {
    const pages = browsingTiers.map((tier) => browsingBudgets[tier].max_pages);

    expect(pages).toEqual(pages.toSorted((a, b) => a - b));
  });
});

const persona = () => ({
  version: 2,
  identity: {
    name: 'Test Shopper',
    age: 34,
    gender: 'female',
    occupation: 'software_engineer' as string | null,
    marital_status: 'married',
    children: 1,
    income_level: 'upper_middle',
    country: 'IN',
    city: 'Pune City',
    region: 'Maharashtra' as string | null,
    zip: '411001',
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
    product_preferences: ['Lightweight', 'Durable wheels'],
    constraints: ['Must have a TSA lock', 'Must state its outside dimensions'],
    must_confirm: ['delivery_date', 'returns_policy', 'reviews'],
  },
  past_experiences: ['Ordered shoes that looked different from the photos.'],
});

type Sample = ReturnType<typeof persona>;

const isValidPersona = (change: (sample: Sample) => void) => {
  const sample = persona();
  change(sample);
  return personaSchema.safeParse(sample).success;
};

describe('personaSchema', () => {
  test('accepts a persona and returns it unchanged', () => {
    expect(personaSchema.parse(persona()) as unknown).toEqual(persona());
  });

  test.each<[string, (sample: Sample) => void]>([
    [
      'no occupation',
      (sample) => {
        sample.identity.occupation = null;
      },
    ],
    [
      'a budget with one price',
      (sample) => {
        sample.mission.budget.min = sample.mission.budget.max;
      },
    ],
    [
      'no must_confirm items',
      (sample) => {
        sample.mission.must_confirm = [];
      },
    ],
  ])('accepts %s', (_, change) => {
    expect(isValidPersona(change)).toBe(true);
  });

  test.each<[string, (sample: Sample) => void]>([
    ['another version', (s) => Object.assign(s, { version: 3 })],
    ['no region in a country that needs one', (s) => Object.assign(s.identity, { region: null })],
    ['an empty region', (s) => Object.assign(s.identity, { region: ' ' })],
    ['an empty name', (s) => Object.assign(s.identity, { name: ' ' })],
    ['an age under 18', (s) => Object.assign(s.identity, { age: 17 })],
    ['an unknown gender', (s) => Object.assign(s.identity, { gender: 'other' })],
    ['an unknown income level', (s) => Object.assign(s.identity, { income_level: 'rich' })],
    ['an unsupported country', (s) => Object.assign(s.identity, { country: 'US' })],
    ['a malformed country', (s) => Object.assign(s.identity, { country: 'india' })],
    ['an empty city', (s) => Object.assign(s.identity, { city: ' ' })],
    ['a malformed zip', (s) => Object.assign(s.identity, { zip: '4110' })],
    ['an email', (s) => Object.assign(s.identity, { email: 'shopper@example.com' })],
    ['an address', (s) => Object.assign(s.identity, { address: 'Flat 302' })],
    ['an unknown device', (s) => Object.assign(s.digital_behavior, { device_type: 'tablet' })],
    [
      'a malformed payment preference',
      (s) => Object.assign(s.digital_behavior, { payment_preference: 'UPI' }),
    ],
    ['a page limit of zero', (s) => Object.assign(s.digital_behavior.browsing, { max_pages: 0 })],
    [
      'a product limit of zero',
      (s) => Object.assign(s.digital_behavior.browsing, { max_products_opened: 0 }),
    ],
    ['an empty product interest', (s) => Object.assign(s.mission, { product_interest: ' ' })],
    ['a budget with min above max', (s) => Object.assign(s.mission.budget, { min: 9000 })],
    ['a budget of zero', (s) => Object.assign(s.mission.budget, { min: 0 })],
    ['a malformed currency', (s) => Object.assign(s.mission.budget, { currency: 'rupees' })],
    ['zero days', (s) => Object.assign(s.mission, { needed_within_days: 0 })],
    ['an empty preference', (s) => Object.assign(s.mission, { product_preferences: [' '] })],
    ['an empty constraint', (s) => Object.assign(s.mission, { constraints: [' '] })],
    [
      'dimensions in must_confirm',
      (s) => Object.assign(s.mission, { must_confirm: ['dimensions'] }),
    ],
    [
      'a must_confirm item listed twice',
      (s) => Object.assign(s.mission, { must_confirm: ['reviews', 'reviews'] }),
    ],
    ['a seventh mission field', (s) => Object.assign(s.mission, { recipient: 'sister' })],
    ['an empty past experience', (s) => Object.assign(s, { past_experiences: [' '] })],
    ['a long past experience', (s) => Object.assign(s, { past_experiences: ['a'.repeat(401)] })],
    ['a description in the document', (s) => Object.assign(s, { description: 'You are...' })],
  ])('rejects %s', (_, change) => {
    expect(isValidPersona(change)).toBe(false);
  });

  test('says what is wrong with a zip or country', () => {
    const issues = (change: (sample: Sample) => void) => {
      const sample = persona();
      change(sample);
      return personaSchema.safeParse(sample).error?.issues.map((issue) => issue.message);
    };

    expect(issues((s) => Object.assign(s.identity, { zip: '4110' }))).toEqual(['Malformed zip']);
    expect(issues((s) => Object.assign(s.identity, { country: 'US' }))).toEqual([
      'Not a supported country',
    ]);
  });
});

describe('readPersona', () => {
  // As saved before version 2: no region.
  const versionOne = () => {
    const { region: _, ...identity } = persona().identity;
    return { ...persona(), version: 1, identity };
  };

  test('returns a current document unchanged', () => {
    expect(readPersona(persona()) as unknown).toEqual(persona());
  });

  test('reads a version 1 document as the current version, with no region', () => {
    expect(readPersona(versionOne()) as unknown).toEqual({
      ...persona(),
      identity: { ...persona().identity, region: null },
    });
  });

  test('throws on a document that is neither version', () => {
    expect(() => readPersona({ ...persona(), version: 3 })).toThrow();
    expect(() => readPersona({ ...versionOne(), identity: { name: 'x' } })).toThrow();
  });
});

const writerOutput = () => ({
  product_preferences: ['Lightweight', 'Durable wheels'],
  constraints: ['Must have a TSA lock', 'Must state its outside dimensions'],
  past_experiences: ['Ordered shoes that looked different from the photos.'],
  about_you:
    'You have been let down by photos.\n\nYou now look for:\n\n- real photos\n- exact sizes',
  how_you_shop: 'You search first, then compare **two or three** options.',
});

describe('personaWriterOutputSchema', () => {
  test('accepts paragraphs, lists and emphasis', () => {
    expect(personaWriterOutputSchema.parse(writerOutput())).toEqual(writerOutput());
  });

  test('accepts a # that is not a heading', () => {
    const output = { ...writerOutput(), about_you: 'You once ordered item #4 from a sale.' };

    expect(personaWriterOutputSchema.safeParse(output).success).toBe(true);
  });

  test.each([
    ['one preference', { product_preferences: ['Lightweight'] }],
    ['three constraints', { constraints: ['A', 'B', 'C'] }],
    ['no past experiences', { past_experiences: [] }],
    ['a long past experience', { past_experiences: ['a'.repeat(401)] }],
    ['an empty section', { about_you: ' ' }],
    ['an unknown field', { name: 'Someone Else' }],
  ])('rejects %s', (_, overrides) => {
    expect(personaWriterOutputSchema.safeParse({ ...writerOutput(), ...overrides }).success).toBe(
      false,
    );
  });

  test.each([
    ['a heading', '## About you\nYou like photos.', 'Must not contain a heading'],
    ['a heading on a later line', 'You like photos.\n# More', 'Must not contain a heading'],
    ['a link', 'See [this store](https://example.com).', 'Must not contain a link or image'],
    ['an image', '![photo](photo.png)', 'Must not contain a link or image'],
    ['a bare URL', 'You read https://example.com first.', 'Must not contain a link or image'],
    ['HTML', 'You <b>really</b> like photos.', 'Must not contain HTML'],
  ])('rejects %s in either section', (_, value, message) => {
    for (const section of ['about_you', 'how_you_shop']) {
      const parsed = personaWriterOutputSchema.safeParse({ ...writerOutput(), [section]: value });

      expect(parsed.error?.issues.map((issue) => issue.message)).toContain(message);
    }
  });
});

describe('createPersonasRequestSchema', () => {
  test('defaults the count and leaves out the country', () => {
    expect(createPersonasRequestSchema.parse({})).toEqual({ count: defaultPersonaCount });
  });

  test('accepts an audience that replaces the scan’s suggestion', () => {
    const audience = {
      age: { min: 21, max: 45 },
      gender: null,
      incomeLevels: ['middle', 'upper_middle'],
    };

    expect(createPersonasRequestSchema.parse({ audience })).toEqual({
      audience,
      count: defaultPersonaCount,
    });
  });

  test('takes no reason or pages with the audience, only the filters', () => {
    const result = createPersonasRequestSchema.safeParse({
      audience: { age: null, gender: null, incomeLevels: null, reason: 'Mine', pages: [] },
    });

    expect(result.success).toBe(false);
  });

  test('accepts a country and a count', () => {
    expect(createPersonasRequestSchema.parse({ country: 'IN', count: maxPersonaCount })).toEqual({
      country: 'IN',
      count: maxPersonaCount,
    });
  });

  test.each([
    ['a malformed country', { country: 'india' }],
    ['a count of zero', { count: 0 }],
    ['a count above the maximum', { count: maxPersonaCount + 1 }],
    ['a fractional count', { count: 1.5 }],
    ['an unknown field', { mix: {} }],
  ])('rejects %s', (_, body) => {
    expect(createPersonasRequestSchema.safeParse(body).success).toBe(false);
  });
});

test('personaWriterOutputSchema sends the model no regex, which a provider may reject', () => {
  expect(JSON.stringify(z.toJSONSchema(personaWriterOutputSchema))).not.toContain('pattern');
});
