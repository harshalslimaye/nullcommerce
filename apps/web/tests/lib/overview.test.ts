import { describe, expect, test } from 'vitest';
import type { Scan } from '../../src/lib/api';
import {
  countryName,
  createErrorReason,
  currencyLabel,
  failureReason,
  formatMoney,
  formatReadAt,
  languageName,
  overviewState,
  parseShopperCount,
  priceAxis,
} from '../../src/lib/overview';

const counts = (total: number, ready: number, failed: number) => ({
  total,
  ready,
  failed,
  loading: total - ready - failed,
});

const scan = (overrides: Partial<Scan> = {}): Scan => ({
  id: crypto.randomUUID(),
  userId: null,
  canonicalUrl: 'https://sundarattars.in',
  name: 'Sundar Attars',
  description: null,
  status: 'ready',
  profile: {
    version: 2,
    market: { country: 'IN', language: 'en-IN', currency: 'INR' },
    categories: [{ name: 'Attars', role: 'core', priceRange: { min: 450, max: 3200 } }],
    audience: null,
  },
  profiledAt: new Date(2026, 10, 12, 10, 42).toISOString(),
  shopperAudience: null,
  errorKind: null,
  errorMessage: null,
  failedAt: null,
  createdAt: new Date(2026, 10, 12, 10, 40).toISOString(),
  shoppers: counts(0, 0, 0),
  visits: { queued: 0, running: 0, finished: 0, failed: 0 },
  ...overrides,
});

const market = (country: string | null) => ({
  profile: {
    version: 2 as const,
    market: { country, language: 'en-IN', currency: 'INR' },
    categories: [],
    audience: null,
  },
});

describe('overviewState', () => {
  test('follows the scan while the store is read', () => {
    expect(overviewState(scan({ status: 'loading', profile: null, profiledAt: null }))).toBe(
      'reading',
    );
    expect(overviewState(scan({ status: 'failed', profile: null }))).toBe('failed');
  });

  test('is ready for shoppers once a supported country is found', () => {
    expect(overviewState(scan())).toBe('read');
  });

  test('needs a country when none was found', () => {
    expect(overviewState(scan(market(null)))).toBe('noCountry');
  });

  test('is not available for countries shoppers cannot be created for', () => {
    expect(overviewState(scan(market('GB')))).toBe('unsupported');
  });

  test('follows the shoppers once some exist', () => {
    expect(overviewState(scan({ shoppers: counts(10, 4, 0) }))).toBe('creating');
    expect(overviewState(scan({ shoppers: counts(10, 9, 1) }))).toBe('created');
  });

  test('follows the visits once shoppers are sent', () => {
    const sent = (queued: number, running: number, finished: number, failed: number) =>
      scan({ shoppers: counts(10, 10, 0), visits: { queued, running, finished, failed } });

    expect(overviewState(sent(4, 2, 3, 1))).toBe('visiting');
    expect(overviewState(sent(0, 1, 9, 0))).toBe('visiting');
    expect(overviewState(sent(0, 0, 9, 1))).toBe('visited');
  });
});

describe('market labels', () => {
  test('names the country, language and currency', () => {
    expect(countryName('IN')).toBe('India');
    expect(languageName('en-IN')).toBe('English (India)');
    expect(currencyLabel('INR')).toBe('Indian rupee (₹)');
  });
});

describe('formatMoney', () => {
  test('uses whole rupees grouped the Indian way', () => {
    expect(formatMoney(175000, 'INR')).toBe('₹1,75,000');
    expect(formatMoney(450, 'INR')).toBe('₹450');
  });
});

describe('formatReadAt', () => {
  test('shows the day, month and 24-hour time', () => {
    expect(formatReadAt(new Date(2026, 10, 12, 10, 42))).toBe('12 Nov, 10:42');
  });
});

describe('priceAxis', () => {
  const categories = [
    { name: 'Attars', role: 'core' as const, priceRange: { min: 450, max: 3200 } },
    { name: 'Gift sets', role: 'core' as const, priceRange: { min: 1200, max: 6500 } },
    { name: 'Roll-ons', role: 'secondary' as const, priceRange: null },
  ];

  test('puts every category on one round axis', () => {
    const { ticks } = priceAxis(categories, 'INR');
    expect(ticks.map((tick) => tick.label)).toEqual(['₹0', '₹2,000', '₹4,000', '₹6,000', '₹8,000']);
    expect(ticks.at(-1)?.left).toBe(100);
  });

  test('places each range on the axis', () => {
    const [attars] = priceAxis(categories, 'INR').rows;
    expect(attars).toMatchObject({ range: '₹450 – ₹3,200', main: true });
    expect(attars?.left).toBeCloseTo(5.625);
    expect(attars?.width).toBeCloseTo(34.375);
  });

  test('marks categories with no prices', () => {
    expect(priceAxis(categories, 'INR').rows[2]).toMatchObject({ range: null, main: false });
  });

  test('has no ticks when no prices were seen', () => {
    expect(priceAxis([categories[2] as (typeof categories)[number]], 'INR').ticks).toEqual([]);
  });

  test('shows a single price once', () => {
    const [row] = priceAxis(
      [{ name: 'Candles', role: 'core', priceRange: { min: 500, max: 500 } }],
      'INR',
    ).rows;
    expect(row?.range).toBe('₹500');
    expect(row?.width).toBeGreaterThan(0);
  });
});

describe('reasons', () => {
  test('explains why a store could not be read', () => {
    expect(failureReason('robots_disallowed')).toContain('rules for automated visitors');
    expect(failureReason(null)).toContain('Try scanning it again');
  });

  test('explains why shoppers could not be created', () => {
    expect(createErrorReason('no_priced_categories')).toContain("didn't see any prices");
    expect(createErrorReason('http_500')).toContain('Try again');
  });
});

describe('parseShopperCount', () => {
  test('takes a whole number from 1 to 50', () => {
    expect(parseShopperCount('1')).toBe(1);
    expect(parseShopperCount(' 10 ')).toBe(10);
    expect(parseShopperCount('50')).toBe(50);
  });

  test.each(['', '0', '51', '2.5', '-3', 'ten', '1e1'])('rejects %j', (input) => {
    expect(parseShopperCount(input)).toBeNull();
  });
});
