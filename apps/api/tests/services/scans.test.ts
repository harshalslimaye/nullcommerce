import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { Db } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import type { Availability } from '../../src/lib/availability';
import { createScan } from '../../src/services/scans';

// Fixed availability answers, so tests never fetch a real robots.txt.
const answer = (availability: Availability) => async () => availability;
const allow = answer({
  allowed: true,
  isAllowed: () => true,
  crawlDelaySeconds: null,
  sitemaps: [],
});

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

describe('createScan().create', () => {
  test('saves a new scan as loading with nothing else filled in', async () => {
    const scan = await createScan(db, allow).create({ url: 'https://example-watches.in' });

    expect(scan).toMatchObject({
      canonicalUrl: 'https://example-watches.in',
      status: 'loading',
      userId: null,
      name: null,
      description: null,
      profile: null,
      profiledAt: null,
      errorKind: null,
      errorMessage: null,
      failedAt: null,
    });
  });

  test('scans only the origin of the address', async () => {
    const scan = await createScan(db, allow).create({ url: 'HTTPS://Example-Watches.in/shop?x=1' });

    expect(scan.canonicalUrl).toBe('https://example-watches.in');
  });

  test('saves another scan when the address has been scanned before', async () => {
    const service = createScan(db, allow);
    const first = await service.create({ url: 'https://example-watches.in' });
    const second = await service.create({ url: 'https://example-watches.in/products' });

    expect(second.id).not.toBe(first.id);
    expect(second.canonicalUrl).toBe(first.canonicalUrl);
  });
});

describe('createScan().create when the store cannot be scanned', () => {
  test('saves the scan as failed when robots.txt blocks us', async () => {
    const errorMessage = "The store's robots.txt blocks NullCommerceBot. Allow it to run a scan.";
    const blocked = answer({ allowed: false, errorKind: 'robots_disallowed', errorMessage });

    const scan = await createScan(db, blocked).create({ url: 'https://example-watches.in' });

    expect(scan).toMatchObject({
      status: 'failed',
      errorKind: 'robots_disallowed',
      errorMessage,
    });
    expect(scan.failedAt).toBeInstanceOf(Date);
    expect(await createScan(db, allow).list()).toEqual([scan]);
  });

  test('saves the scan as failed when the store cannot be reached', async () => {
    const unreachable = answer({
      allowed: false,
      errorKind: 'unreachable',
      errorMessage: 'Could not reach https://example-watches.in/robots.txt.',
    });

    const scan = await createScan(db, unreachable).create({ url: 'https://example-watches.in' });

    expect(scan).toMatchObject({ status: 'failed', errorKind: 'unreachable' });
  });

  test('checks the origin of the address', async () => {
    const checked: string[] = [];
    const recording = async (origin: string) => {
      checked.push(origin);
      return allow();
    };

    await createScan(db, recording).create({ url: 'https://example-watches.in/shop?x=1' });

    expect(checked).toEqual(['https://example-watches.in']);
  });
});

describe('createScan().list', () => {
  test('returns no scans when none have been saved', async () => {
    expect(await createScan(db, allow).list()).toEqual([]);
  });

  test('returns every saved scan, including repeat scans of one address', async () => {
    const service = createScan(db, allow);
    const first = await service.create({ url: 'https://example-watches.in' });
    const second = await service.create({ url: 'https://example-watches.in' });

    const ids = (await service.list()).map((scan) => scan.id);

    expect(ids.sort()).toEqual([first.id, second.id].sort());
  });
});

describe('createScan().create with agents', () => {
  const india = { country: 'IN', language: 'en-IN', currency: 'INR' };
  const categories = [
    {
      name: 'Watches',
      role: 'core' as const,
      pages: ['https://example-watches.in/collections/watches'],
      priceText: { min: 'MRP ₹45,000', max: 'MRP ₹45,000' },
      priceRange: { min: 45_000, max: 45_000 },
    },
  ];

  test('runs the agents for an allowed store and returns their answers', async () => {
    const ran: string[] = [];
    const runAgents = async (origin: string) => {
      ran.push(origin);
      return { market: india, categories };
    };

    const scan = await createScan(db, allow, runAgents).create({
      url: 'https://example-watches.in/shop',
    });

    expect(ran).toEqual(['https://example-watches.in']);
    expect(scan).toMatchObject({ status: 'loading', agents: { market: india, categories } });
  });

  test('does not run the agents for a blocked store', async () => {
    const blocked = answer({
      allowed: false,
      errorKind: 'robots_disallowed',
      errorMessage: "The store's robots.txt blocks NullCommerceBot. Allow it to run a scan.",
    });
    let ran = false;

    const scan = await createScan(db, blocked, async () => {
      ran = true;
      return { market: india, categories };
    }).create({ url: 'https://example-watches.in' });

    expect(ran).toBe(false);
    expect(scan).toMatchObject({ status: 'failed' });
  });
});
