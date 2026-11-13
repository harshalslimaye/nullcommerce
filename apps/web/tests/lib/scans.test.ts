import { describe, expect, test } from 'vitest';
import type { Scan } from '../../src/lib/api';
import {
  attentionItems,
  filterRows,
  formatScanned,
  isRunning,
  storeHost,
  storeOptions,
  toRows,
} from '../../src/lib/scans';

const now = new Date(2026, 10, 12, 15, 0);
const noShoppers = { total: 0, ready: 0, failed: 0, loading: 0 };
const noVisits = { queued: 0, running: 0, finished: 0, failed: 0 };

const scan = (overrides: Partial<Scan>): Scan => ({
  id: crypto.randomUUID(),
  userId: null,
  canonicalUrl: 'https://www.sundarattars.in',
  name: null,
  description: null,
  status: 'loading',
  profile: null,
  profiledAt: null,
  shopperAudience: null,
  errorKind: null,
  errorMessage: null,
  failedAt: null,
  createdAt: new Date(2026, 10, 12, 10, 40).toISOString(),
  shoppers: noShoppers,
  visits: noVisits,
  ...overrides,
});

const profile = (country: string | null): NonNullable<Scan['profile']> => ({
  version: 2,
  market: { country, language: 'en-IN', currency: 'INR' },
  categories: [
    { name: 'Attars', role: 'core', priceRange: { min: 450, max: 3200 } },
    { name: 'Bakhoor', role: 'secondary', priceRange: null },
  ],
  audience: null,
});

const ready = (overrides: Partial<Scan> = {}) =>
  scan({
    status: 'ready',
    name: 'Sundar Attars',
    profile: profile('IN'),
    profiledAt: new Date(2026, 10, 12, 10, 42).toISOString(),
    ...overrides,
  });

const failed = (overrides: Partial<Scan> = {}) =>
  scan({
    status: 'failed',
    canonicalUrl: 'https://taratextiles.in',
    errorKind: 'robots_disallowed',
    errorMessage: 'Disallowed',
    failedAt: new Date(2026, 10, 9).toISOString(),
    createdAt: new Date(2026, 10, 9).toISOString(),
    ...overrides,
  });

const shoppers = (total: number, readyCount: number, failedCount: number) => ({
  total,
  ready: readyCount,
  failed: failedCount,
  loading: total - readyCount - failedCount,
});

describe('storeHost', () => {
  test('drops the scheme and www', () => {
    expect(storeHost('https://www.sundarattars.in/')).toBe('sundarattars.in');
    expect(storeHost('https://shop.example.com')).toBe('shop.example.com');
  });
});

describe('formatScanned', () => {
  test('uses Today and Yesterday for recent days', () => {
    expect(formatScanned(new Date(2026, 10, 12, 0, 5), now)).toBe('Today');
    expect(formatScanned(new Date(2026, 10, 11, 23, 59), now)).toBe('Yesterday');
  });

  test('uses day and month this year, and adds the year otherwise', () => {
    expect(formatScanned(new Date(2026, 10, 2), now)).toBe('2 Nov');
    expect(formatScanned(new Date(2025, 10, 2), now)).toBe('2 Nov 2025');
  });
});

describe('toRows', () => {
  test('works out where each scan is', () => {
    const rows = toRows(
      [
        scan({}),
        failed(),
        ready(),
        ready({ shoppers: shoppers(10, 3, 0) }),
        ready({ shoppers: shoppers(10, 10, 0) }),
      ],
      now,
    );
    expect(rows.map((row) => row.state)).toEqual([
      'reading',
      'failed',
      'check',
      'creating',
      'ready',
    ]);
  });

  test('shows progress while shoppers are written, and failures once done', () => {
    const [creating, done, clean] = toRows(
      [
        ready({ shoppers: shoppers(10, 3, 1) }),
        ready({ shoppers: shoppers(10, 8, 2) }),
        ready({ shoppers: shoppers(10, 10, 0) }),
      ],
      now,
    );
    expect(creating?.detail).toBe('3 of 10 ready');
    expect(done?.detail).toBe("2 of 10 couldn't be created");
    expect(clean?.detail).toBe('');
  });

  test('follows the visits once shoppers are sent, with progress and failures', () => {
    const sent = (queued: number, running: number, finished: number, failedVisits: number) =>
      ready({
        shoppers: shoppers(10, 10, 0),
        visits: { queued, running, finished, failed: failedVisits },
      });
    const [visiting, visited, clean] = toRows(
      [sent(3, 2, 4, 1), sent(0, 0, 8, 2), sent(0, 0, 10, 0)],
      now,
    );

    expect(visiting).toMatchObject({ state: 'visiting', detail: '5 of 10 visited' });
    expect(visited).toMatchObject({ state: 'visited', detail: "2 of 10 couldn't finish" });
    expect(clean).toMatchObject({ state: 'visited', detail: '' });
    expect(isRunning('visiting')).toBe(true);
    expect(isRunning('visited')).toBe(false);
  });

  test('counts shoppers only once some exist', () => {
    const [none, some] = toRows([ready(), ready({ shoppers: shoppers(10, 10, 0) })], now);
    expect(none?.shoppers).toBeNull();
    expect(some?.shoppers).toBe(10);
  });

  test('keeps the order it was given and dates each scan by when it started', () => {
    const rows = toRows([scan({}), failed()], now);
    expect(rows.map((row) => row.scanned)).toEqual(['Today', '9 Nov']);
  });

  test('names a store by its address until it is read', () => {
    const [row] = toRows([scan({})], now);
    expect(row?.name).toBe('sundarattars.in');
  });

  test('summarises what a read scan found', () => {
    const read = ready();
    const unclear = ready({ profile: profile(null) });
    const reading = scan({});
    const found = new Map(toRows([read, unclear, reading], now).map((row) => [row.id, row.found]));
    expect(found.get(read.id)).toBe('2 categories · India');
    expect(found.get(unclear.id)).toBe('2 categories · Country unclear');
    expect(found.get(reading.id)).toBeNull();
  });
});

describe('isRunning', () => {
  test('is true while the store is read or shoppers are written', () => {
    expect(isRunning('reading')).toBe(true);
    expect(isRunning('creating')).toBe(true);
    expect(isRunning('check')).toBe(false);
    expect(isRunning('ready')).toBe(false);
    expect(isRunning('failed')).toBe(false);
  });
});

describe('filterRows', () => {
  const rows = toRows([ready(), failed(), scan({ canonicalUrl: 'https://neelhome.in' })], now);

  test('filters by store, status and search together', () => {
    expect(filterRows(rows, { store: 'taratextiles.in', state: '', q: '' })).toHaveLength(1);
    expect(filterRows(rows, { store: '', state: 'check', q: '' })).toHaveLength(1);
    expect(filterRows(rows, { store: '', state: '', q: 'SUNDAR' })).toHaveLength(1);
    expect(filterRows(rows, { store: '', state: '', q: 'neelhome' })).toHaveLength(1);
    expect(filterRows(rows, { store: 'taratextiles.in', state: 'check', q: '' })).toHaveLength(0);
  });

  test('returns everything without filters', () => {
    expect(filterRows(rows, { store: '', state: '', q: '  ' })).toHaveLength(3);
  });
});

describe('storeOptions', () => {
  test('lists each store once, by its found name, sorted', () => {
    const rows = toRows([scan({}), ready(), failed(), ready()], now);
    expect(storeOptions(rows)).toEqual([
      { value: 'sundarattars.in', label: 'Sundar Attars' },
      { value: 'taratextiles.in', label: 'taratextiles.in' },
    ]);
  });
});

describe('attentionItems', () => {
  const items = (scans: Scan[]) => attentionItems(toRows(scans, now), scans);

  test('flags visits that could not finish', () => {
    const [item] = items([
      ready({
        shoppers: shoppers(10, 10, 0),
        visits: { queued: 0, running: 0, finished: 8, failed: 2 },
      }),
    ]);
    expect(item).toMatchObject({ tag: 'Some visits failed', tone: 'brick' });
    expect(item?.text).toContain('2 of 10 simulated shoppers');
  });

  test('flags a store that could not be read, with the reason', () => {
    const [item] = items([failed()]);
    expect(item).toMatchObject({ tag: "Couldn't read", action: 'See why' });
    expect(item?.text).toContain("rules don't allow automated visitors");
  });

  test('explains a scan cut short by a restart', () => {
    expect(items([failed({ errorKind: 'interrupted' })])[0]?.text).toBe(
      'We were interrupted while reading this store. Scan it again.',
    );
  });

  test('falls back to a general message for other failures', () => {
    expect(items([failed({ errorKind: 'model_failed' })])[0]?.text).toContain(
      'Try scanning it again',
    );
  });

  test('asks to confirm the country before shoppers are created', () => {
    expect(items([ready()])[0]).toMatchObject({
      tag: 'Needs a check',
      text: 'Confirm the country we found before creating shoppers.',
      action: 'Review',
    });
  });

  test('asks for a country when none was found', () => {
    expect(items([ready({ profile: profile(null) })])[0]?.text).toContain(
      "couldn't tell which country",
    );
  });

  test('flags shoppers that could not be created once the rest are done', () => {
    expect(items([ready({ shoppers: shoppers(10, 8, 2) })])[0]).toMatchObject({
      tag: 'Some shoppers failed',
      text: "2 of 10 simulated shoppers couldn't be created. Try creating them again.",
    });
    expect(items([ready({ shoppers: shoppers(10, 7, 2) })])).toEqual([]);
  });

  test('ignores scans with nothing to do', () => {
    const scans = [
      ready({ shoppers: shoppers(10, 10, 0) }),
      scan({ canonicalUrl: 'https://neelhome.in' }),
    ];
    expect(items(scans)).toEqual([]);
  });

  test("only looks at each store's latest scan", () => {
    const latest = ready({ shoppers: shoppers(10, 10, 0) });
    const older = failed({ canonicalUrl: 'https://sundarattars.in' });
    expect(items([latest, older])).toEqual([]);
  });
});
