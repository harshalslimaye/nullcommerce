import { en_IN } from '@faker-js/faker';
import {
  browsingBudgets,
  incomeLevels,
  mustConfirmItems,
  neededWithinDays,
  personaSchema,
} from '@nullcommerce/shared';
import { describe, expect, test } from 'vitest';
import {
  createSeededFaker,
  type DrawFactsInput,
  drawDeviceTypes,
  drawFacts,
  fakerRandom,
  pricedCategories,
} from '../../src/lib/draw-persona';
import { seeded } from '../helpers/random';

const luggage = { name: 'Luggage', role: 'core', priceRange: { min: 1000, max: 100_000 } } as const;

const input = (overrides: Partial<DrawFactsInput> = {}): DrawFactsInput => ({
  template: {
    age: 34,
    gender: 'female',
    occupation: 'Test engineers',
    maritalStatus: 'married',
    children: 1,
    incomeLevel: 'high',
  },
  country: 'IN',
  currency: 'INR',
  categories: [luggage],
  locations: [
    { city: 'Testpur', region: 'Test State', postalCode: '411001' },
    { city: 'Otherabad', region: 'Test State', postalCode: '560001' },
  ],
  paymentMethods: [{ code: 'upi' }, { code: 'debit_card' }],
  deviceType: 'mobile',
  incomeLevels,
  ...overrides,
});

const draw = (seed: string, overrides: Partial<DrawFactsInput> = {}) =>
  drawFacts(input(overrides), createSeededFaker('IN', seed));

const seeds = Array.from({ length: 100 }, (_, i) => `seed-${i}`);

describe('pricedCategories', () => {
  test('keeps only categories with a price range above zero', () => {
    const categories = [
      luggage,
      { name: 'Gift cards', role: 'secondary', priceRange: null },
      { name: 'Free samples', role: 'secondary', priceRange: { min: 0, max: 100 } },
    ] as const;

    expect(pricedCategories(categories).map((category) => category.name)).toEqual(['Luggage']);
  });
});

describe('createSeededFaker', () => {
  test('gives the same values for the same seed', () => {
    expect(draw('same')).toEqual(draw('same'));
  });

  test('gives different values for different seeds', () => {
    expect(new Set(seeds.map((seed) => draw(seed).identity.name)).size).toBeGreaterThan(1);
  });

  test('keeps each shopper’s draws apart from the others', () => {
    const alone = draw('first');
    const other = createSeededFaker('IN', 'second');
    const first = createSeededFaker('IN', 'first');
    other.number.float();

    expect(drawFacts(input(), first)).toEqual(alone);
  });

  test('has no fallback for a country without a locale', () => {
    expect(() => createSeededFaker('US', 'seed')).toThrow(RangeError);
  });

  test('draws numbers from 0 up to but not including 1', () => {
    const random = fakerRandom(createSeededFaker('IN', 'seed'));

    for (let i = 0; i < 1000; i += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('drawDeviceTypes', () => {
  const count = (devices: string[], device: string) =>
    devices.filter((item) => item === device).length;

  test('splits an even count in half', () => {
    const devices = drawDeviceTypes(10, seeded(1));

    expect(count(devices, 'mobile')).toBe(5);
    expect(count(devices, 'desktop')).toBe(5);
  });

  test('catches up with the devices already taken', () => {
    const devices = drawDeviceTypes(3, seeded(1), ['mobile', 'mobile', 'mobile']);

    expect(count(devices, 'desktop')).toBe(3);
  });

  test('splits what is left after catching up', () => {
    const devices = drawDeviceTypes(4, seeded(1), ['desktop', 'desktop']);

    expect(count(devices, 'mobile')).toBe(3);
    expect(count(devices, 'desktop')).toBe(1);
  });

  test('gives an odd count’s extra shopper either device', () => {
    const counts = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) =>
      count(drawDeviceTypes(9, seeded(seed)), 'mobile'),
    );

    expect(new Set(counts)).toEqual(new Set([4, 5]));
  });

  test('shuffles the devices', () => {
    const orders = [1, 2, 3, 4, 5].map((seed) => drawDeviceTypes(10, seeded(seed)).join());

    expect(new Set(orders).size).toBeGreaterThan(1);
  });

  test('gives no devices for no shoppers', () => {
    expect(drawDeviceTypes(0)).toEqual([]);
  });

  test.each([[-1], [1.5]])('throws for a count of %p', (shoppers) => {
    expect(() => drawDeviceTypes(shoppers)).toThrow(RangeError);
  });
});

describe('drawFacts', () => {
  test('copies the template and the country', () => {
    expect(draw('seed').identity).toMatchObject({
      age: 34,
      gender: 'female',
      occupation: 'Test engineers',
      marital_status: 'married',
      children: 1,
      income_level: 'high',
      country: 'IN',
    });
  });

  test.each(['female', 'male'] as const)(
    'gives a %s shopper a first name for that gender',
    (gender) => {
      const firstNames = (en_IN.person?.first_name ?? {}) as Record<string, string[]>;
      const names = firstNames[gender] ?? [];

      expect(names.length).toBeGreaterThan(0);
      for (const seed of seeds) {
        const template = { ...input().template, gender };
        const name = draw(seed, { template }).identity.name;

        expect(names.some((first) => name.startsWith(`${first} `))).toBe(true);
      }
    },
  );

  test('keeps a location’s city and postal code together', () => {
    const pairs = new Set(
      seeds.map((seed) => {
        const { city, zip } = draw(seed).identity;
        return `${city}:${zip}`;
      }),
    );

    expect(pairs).toEqual(new Set(['Testpur:411001', 'Otherabad:560001']));
  });

  test('uses the device it is given', () => {
    expect(draw('seed', { deviceType: 'desktop' }).digital_behavior.device_type).toBe('desktop');
  });

  test('draws every payment method', () => {
    const methods = seeds.map((seed) => draw(seed).digital_behavior.payment_preference);

    expect(new Set(methods)).toEqual(new Set(['upi', 'debit_card']));
  });

  test('gives browsing limits from one of the four tiers', () => {
    const tiers = new Set(Object.values(browsingBudgets).map((budget) => JSON.stringify(budget)));

    for (const seed of seeds) {
      const { max_pages, max_products_opened } = draw(seed).digital_behavior.browsing;

      expect(tiers.has(JSON.stringify({ max_pages, max_products_opened }))).toBe(true);
    }
  });

  test('sends the shopper to one of the categories', () => {
    const shoes = { name: 'Shoes', role: 'core', priceRange: { min: 500, max: 5000 } } as const;
    const interests = seeds.map(
      (seed) => draw(seed, { categories: [luggage, shoes] }).mission.product_interest,
    );

    expect(new Set(interests)).toEqual(new Set(['Luggage', 'Shoes']));
  });

  test('splits budgets over only the income levels the shoppers were drawn from', () => {
    const facts = drawFacts(
      input({ incomeLevels: ['middle', 'upper_middle', 'high'] }),
      createSeededFaker('IN', 'seed'),
    );

    expect(facts.mission.budget).toEqual({ min: 22_000, max: 100_000, currency: 'INR' });
  });

  test('works out the budget from the category and income level, in the scan’s currency', () => {
    expect(draw('seed').mission.budget).toEqual({ min: 40_000, max: 100_000, currency: 'INR' });
  });

  test('takes needed_within_days from the fixed list', () => {
    const days = new Set(seeds.map((seed) => draw(seed).mission.needed_within_days));

    expect([...days].every((day) => (neededWithinDays as readonly number[]).includes(day))).toBe(
      true,
    );
    expect(days.size).toBeGreaterThan(1);
  });

  test('picks 3 to 5 different must_confirm items', () => {
    const counts = new Set<number>();

    for (const seed of seeds) {
      const items = draw(seed).mission.must_confirm;
      counts.add(items.length);

      expect(new Set(items).size).toBe(items.length);
      expect(items.every((item) => mustConfirmItems.includes(item))).toBe(true);
    }
    expect(counts).toEqual(new Set([3, 4, 5]));
  });

  test('leaves what the model writes out of the facts', () => {
    const facts = draw('seed');

    expect(facts.mission).not.toHaveProperty('product_preferences');
    expect(facts.mission).not.toHaveProperty('constraints');
    expect(facts).not.toHaveProperty('past_experiences');
  });

  test('passes personaSchema once the written parts are added', () => {
    for (const seed of seeds) {
      const facts = draw(seed);
      const persona = {
        ...facts,
        mission: {
          ...facts.mission,
          product_preferences: ['Lightweight', 'Durable wheels'],
          constraints: ['Must state its size', 'Must have a lock'],
        },
        past_experiences: ['Ordered shoes that looked different from the photos.'],
      };

      expect(personaSchema.safeParse(persona).success).toBe(true);
    }
  });

  test.each([
    ['locations', { locations: [] }],
    ['categories', { categories: [] }],
    ['payment methods', { paymentMethods: [] }],
  ])('throws with no %s', (_, overrides) => {
    expect(() => draw('seed', overrides)).toThrow(RangeError);
  });
});
