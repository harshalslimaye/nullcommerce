import type { Persona } from '@nullcommerce/shared';
import { describe, expect, test } from 'vitest';
import type { Shopper } from '../../src/lib/api';
import {
  budgetMap,
  deadlineDots,
  descriptionSections,
  deviceCounts,
  initials,
  isReady,
  lineUp,
  placeOf,
  type ReadyShopper,
  tierOf,
  timeCounts,
  timeLabel,
  tintOf,
  wantsLine,
} from '../../src/lib/shoppers';

type Overrides = {
  name?: string;
  region?: string | null;
  category?: string;
  budget?: [number, number];
  days?: number;
  device?: 'mobile' | 'desktop';
  maxPages?: number;
};

const persona = ({
  name = 'Priya Nair',
  region = 'Kerala',
  category = 'Attars',
  budget = [1100, 1600],
  days = 7,
  device = 'mobile',
  maxPages = 10,
}: Overrides = {}): Persona => ({
  version: 2,
  identity: {
    name,
    age: 34,
    gender: 'female',
    occupation: 'Registered nurses',
    marital_status: 'married',
    children: 1,
    income_level: 'middle',
    country: 'IN',
    city: 'Kochi',
    region,
    zip: '682001',
  },
  digital_behavior: {
    device_type: device,
    payment_preference: 'upi',
    browsing: { max_products_opened: maxPages / 2, max_pages: maxPages },
  },
  mission: {
    product_interest: category,
    budget: { min: budget[0], max: budget[1], currency: 'INR' },
    needed_within_days: days,
    product_preferences: ['A floral scent', 'Gift wrapping'],
    constraints: ['Alcohol-free oil', '12 ml or smaller'],
    must_confirm: ['shipping_cost', 'reviews', 'returns_policy'],
  },
  past_experiences: ['A late candle.'],
});

const shopper = (overrides: Overrides = {}, status: Shopper['status'] = 'ready'): Shopper => ({
  id: crypto.randomUUID(),
  scanId: '00000000-0000-0000-0000-000000000000',
  templateId: null,
  status,
  persona: status === 'ready' ? persona(overrides) : null,
  description: status === 'ready' ? 'You are Priya.' : null,
  errorKind: null,
  errorMessage: null,
  failedAt: null,
  visitStatus: null,
  visitOutcome: null,
  visitErrorKind: null,
  visitErrorMessage: null,
  visitStartedAt: null,
  visitFinishedAt: null,
});

const ready = (overrides: Overrides = {}) => shopper(overrides) as ReadyShopper;

describe('isReady', () => {
  test('is true only for shoppers with a saved document', () => {
    expect(isReady(shopper())).toBe(true);
    expect(isReady(shopper({}, 'loading'))).toBe(false);
    expect(isReady(shopper({}, 'failed'))).toBe(false);
  });
});

describe('tiers', () => {
  test('finds the tier from the page limit', () => {
    expect(tierOf(10)).toBe('quick');
    expect(tierOf(50)).toBe('casual');
    expect(tierOf(13)).toBeNull();
  });

  test('labels the time a shopper has', () => {
    expect(timeLabel(20)).toBe('Some time · up to 20 pages');
    expect(timeLabel(13)).toBe('up to 13 pages');
  });

  test('counts shoppers per tier, quickest first', () => {
    const counts = timeCounts([
      ready({ maxPages: 10 }),
      ready({ maxPages: 10 }),
      ready({ maxPages: 30 }),
    ]);
    expect(counts.map(({ label, count }) => [label, count])).toEqual([
      ['Quick look', 2],
      ['Some time', 0],
      ['Takes their time', 1],
      ['Browsing at leisure', 0],
    ]);
  });
});

describe('labels', () => {
  test('uses two initials', () => {
    expect(initials('Priya Nair')).toBe('PN');
    expect(initials('Anuraag Kumar Panicker')).toBe('AK');
  });

  test('shows the region when there is one', () => {
    expect(placeOf(persona().identity)).toBe('Kochi, Kerala');
    expect(placeOf(persona({ region: null }).identity)).toBe('Kochi');
  });

  test('sums up what the shopper wants', () => {
    expect(wantsLine(persona())).toBe(
      'Looking for Attars at ₹1,100 – ₹1,600, needed within 7 days.',
    );
  });

  test('gives a shopper the same tint every time', () => {
    const id = crypto.randomUUID();
    expect(tintOf(id)).toBe(tintOf(id));
  });
});

describe('lineUp', () => {
  const shoppers = [
    ready({ category: 'Attars', device: 'mobile' }),
    ready({ category: 'Gift sets', device: 'desktop' }),
    ready({ category: 'Attars', device: 'desktop' }),
  ];

  test('groups shoppers by what they look for, in order of first appearance', () => {
    const groups = lineUp(shoppers, { category: 'all', device: 'all' });
    expect(groups.map((group) => [group.name, group.items.length])).toEqual([
      ['Attars', 2],
      ['Gift sets', 1],
    ]);
  });

  test('filters by category and device together', () => {
    const groups = lineUp(shoppers, { category: 'Attars', device: 'desktop' });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items).toHaveLength(1);
  });
});

describe('budgetMap', () => {
  const categories = [
    { name: 'Attars', priceRange: { min: 450, max: 3200 } },
    { name: 'Gift sets', priceRange: { min: 1200, max: 6500 } },
  ];

  test('puts each shopper at the middle of their budget, on their category row', () => {
    const { rows, ticks } = budgetMap(
      [ready({ budget: [1000, 2000] }), ready({ category: 'Gift sets', budget: [4000, 6000] })],
      categories,
      'INR',
    );
    expect(ticks.at(-1)?.label).toBe('₹8,000');
    expect(rows.map((row) => row.name)).toEqual(['Attars', 'Gift sets']);
    expect(rows[0]?.tokens[0]?.left).toBeCloseTo(18.75);
    expect(rows[0]?.range).toBe('₹450 – ₹3,200');
  });

  test('spreads shoppers with close budgets apart around their average', () => {
    const { rows } = budgetMap(
      [ready({ budget: [1000, 1200] }), ready({ budget: [1050, 1250] })],
      categories,
      'INR',
    );
    const tokens = rows[0]?.tokens ?? [];
    expect(tokens.map((token) => token.offset)).toEqual([-18, 18]);
    expect(tokens[0]?.left).toBe(tokens[1]?.left);
  });

  test('handles a category the scan no longer lists', () => {
    const { rows } = budgetMap([ready({ category: 'Candles' })], categories, 'INR');
    expect(rows[0]).toMatchObject({ name: 'Candles', range: null, width: 0 });
  });
});

describe('summaries', () => {
  test('counts devices', () => {
    expect(deviceCounts([ready(), ready({ device: 'desktop' }), ready()])).toEqual({
      phones: 2,
      computers: 1,
    });
  });

  test('places deadlines from 2 to 30 days, stacking the same deadline', () => {
    const dots = deadlineDots([ready({ days: 2 }), ready({ days: 30 }), ready({ days: 2 })]);
    expect(dots.map(({ left, level }) => [left, level])).toEqual([
      [0, 0],
      [100, 0],
      [0, 1],
    ]);
  });
});

describe('descriptionSections', () => {
  test('splits the description into its sections', () => {
    const description =
      'You are Priya.\n\n## About you\n\nYou teach maths.\n\n- You like jasmine.\n\n## How you shop\n\nYou shop on your phone.';
    expect(descriptionSections(description)).toEqual({
      about: 'You teach maths.\n\n- You like jasmine.',
      howTheyShop: 'You shop on your phone.',
    });
  });

  test('is empty without a description', () => {
    expect(descriptionSections(null)).toEqual({ about: '', howTheyShop: '' });
  });
});
