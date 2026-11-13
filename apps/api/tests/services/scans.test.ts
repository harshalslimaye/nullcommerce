import type { Availability, ResolvedOrigin } from '@nullcommerce/ai';
import { ScanError } from '@nullcommerce/ai';
import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import type { Persona } from '@nullcommerce/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { RunAgents } from '../../src/lib/run';
import { createScan } from '../../src/services/scans';

// Fixed availability answers, so tests never fetch a real robots.txt.
const answer = (availability: Availability) => async () => availability;
const allow = answer({
  allowed: true,
  isAllowed: () => true,
  crawlDelaySeconds: null,
  sitemaps: [],
});

// An address that resolves to itself, as a store with no redirect does.
const stay = async (origin: string): Promise<ResolvedOrigin> => ({ ok: true, origin });

// Agents that never finish, so a scan stays loading for as long as a test needs.
const idle: RunAgents = () => new Promise(() => undefined);

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

// Saves shoppers in the given states. Only their state matters to these tests.
const addShoppers = (scanId: string, states: ('loading' | 'ready' | 'failed')[]) =>
  db.insert(schema.personas).values(
    states.map((status) => ({
      scanId,
      status,
      ...(status === 'ready' ? { persona: {} as Persona, description: 'A shopper.' } : {}),
      ...(status === 'failed'
        ? { errorKind: 'model_failed', errorMessage: 'Failed.', failedAt: new Date() }
        : {}),
    })),
  );

describe('createScan().create', () => {
  test('saves a new scan as loading with nothing else filled in', async () => {
    const scan = await createScan(db, { resolve: stay, runAgents: idle, check: allow }).create({
      url: 'https://example-watches.in',
    });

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
      shoppers: { total: 0, ready: 0, failed: 0, loading: 0 },
      visits: { queued: 0, running: 0, finished: 0, failed: 0 },
    });
    expect(scan.createdAt).toBeInstanceOf(Date);
  });

  test('scans only the origin of the address', async () => {
    const scan = await createScan(db, { resolve: stay, runAgents: idle, check: allow }).create({
      url: 'HTTPS://Example-Watches.in/shop?x=1',
    });

    expect(scan.canonicalUrl).toBe('https://example-watches.in');
  });

  test('saves another scan when the address has been scanned before', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const first = await service.create({ url: 'https://example-watches.in' });
    const second = await service.create({ url: 'https://example-watches.in/products' });

    expect(second.id).not.toBe(first.id);
    expect(second.canonicalUrl).toBe(first.canonicalUrl);
  });
});

describe('createScan().create when the store cannot be scanned', () => {
  test('saves the scan as failed when no model is configured to read it', async () => {
    const scan = await createScan(db, { resolve: stay, check: allow }).create({
      url: 'https://example-watches.in',
    });

    expect(scan).toMatchObject({ status: 'failed', errorKind: 'model_unavailable' });
    expect(scan.failedAt).toBeInstanceOf(Date);
  });

  test('saves the scan as failed when robots.txt blocks us', async () => {
    const errorMessage = "The store's robots.txt blocks NullCommerceBot. Allow it to run a scan.";
    const blocked = answer({ allowed: false, errorKind: 'robots_disallowed', errorMessage });

    const scan = await createScan(db, { resolve: stay, runAgents: idle, check: blocked }).create({
      url: 'https://example-watches.in',
    });

    expect(scan).toMatchObject({
      status: 'failed',
      errorKind: 'robots_disallowed',
      errorMessage,
    });
    expect(scan.failedAt).toBeInstanceOf(Date);
    expect(await createScan(db, { resolve: stay, runAgents: idle, check: allow }).list()).toEqual([
      scan,
    ]);
  });

  test('saves the scan as failed when the store cannot be reached', async () => {
    const unreachable = answer({
      allowed: false,
      errorKind: 'unreachable',
      errorMessage: 'Could not reach https://example-watches.in/robots.txt.',
    });

    const scan = await createScan(db, {
      resolve: stay,
      runAgents: idle,
      check: unreachable,
    }).create({
      url: 'https://example-watches.in',
    });

    expect(scan).toMatchObject({ status: 'failed', errorKind: 'unreachable' });
  });

  test('checks the origin of the address', async () => {
    const checked: string[] = [];
    const recording = async (origin: string) => {
      checked.push(origin);
      return allow();
    };

    await createScan(db, { resolve: stay, runAgents: idle, check: recording }).create({
      url: 'https://example-watches.in/shop?x=1',
    });

    expect(checked).toEqual(['https://example-watches.in']);
  });
});

describe('createScan().list', () => {
  test('returns no scans when none have been saved', async () => {
    expect(await createScan(db, { resolve: stay, runAgents: idle, check: allow }).list()).toEqual(
      [],
    );
  });

  test('returns every saved scan, including repeat scans of one address', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const first = await service.create({ url: 'https://example-watches.in' });
    const second = await service.create({ url: 'https://example-watches.in' });

    const ids = (await service.list()).map((scan) => scan.id);

    expect(ids.sort()).toEqual([first.id, second.id].sort());
  });

  test('returns the newest scan first', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const older = await service.create({ url: 'https://older-store.in' });
    const newer = await service.create({ url: 'https://newer-store.in' });
    await db
      .update(schema.scans)
      .set({ createdAt: new Date('2026-11-01T10:00:00Z') })
      .where(eq(schema.scans.id, older.id));

    expect((await service.list()).map((scan) => scan.id)).toEqual([newer.id, older.id]);
  });

  test("counts each scan's shoppers by state", async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const busy = await service.create({ url: 'https://example-watches.in' });
    const quiet = await service.create({ url: 'https://other-store.in' });
    await addShoppers(busy.id, ['ready', 'ready', 'failed', 'loading']);

    const shoppers = new Map((await service.list()).map((scan) => [scan.id, scan.shoppers]));

    expect(shoppers.get(busy.id)).toEqual({ total: 4, ready: 2, failed: 1, loading: 1 });
    expect(shoppers.get(quiet.id)).toEqual({ total: 0, ready: 0, failed: 0, loading: 0 });
  });

  test("counts each scan's visits by state", async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const scan = await service.create({ url: 'https://example-watches.in' });
    const now = new Date();
    const ready = {
      scanId: scan.id,
      status: 'ready' as const,
      persona: {} as Persona,
      description: 'A shopper.',
    };
    await db.insert(schema.personas).values([
      ready,
      { ...ready, visitStatus: 'queued' },
      { ...ready, visitStatus: 'running', visitStartedAt: now },
      {
        ...ready,
        visitStatus: 'finished',
        visitOutcome: 'would_buy',
        visitStartedAt: now,
        visitFinishedAt: now,
      },
      { ...ready, visitStatus: 'failed', visitErrorKind: 'visit_failed', visitFinishedAt: now },
    ]);

    const [listed] = await service.list();

    expect(listed?.visits).toEqual({ queued: 1, running: 1, finished: 1, failed: 1 });
    expect(listed?.shoppers).toEqual({ total: 5, ready: 5, failed: 0, loading: 0 });
  });
});

describe('createScan().get', () => {
  test('returns the saved scan with that id', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const saved = await service.create({ url: 'https://example-watches.in' });

    expect(await service.get(saved.id)).toEqual(saved);
  });

  test('returns only the scan asked for', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    await service.create({ url: 'https://other-store.in' });
    const wanted = await service.create({ url: 'https://example-watches.in' });

    expect(await service.get(wanted.id)).toEqual(wanted);
  });

  test("counts the scan's shoppers by state", async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const saved = await service.create({ url: 'https://example-watches.in' });
    await addShoppers(saved.id, ['ready', 'loading']);

    expect((await service.get(saved.id))?.shoppers).toEqual({
      total: 2,
      ready: 1,
      failed: 0,
      loading: 1,
    });
  });

  test('returns a profile saved as an older version as the current one', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });
    const [old] = await db
      .insert(schema.scans)
      .values({
        canonicalUrl: 'https://example-watches.in',
        status: 'ready',
        profile: {
          version: 1,
          market: { country: 'IN', language: 'en-IN', currency: 'INR' },
          categories: [{ name: 'Watches', role: 'core', priceRange: { min: 1200, max: 18000 } }],
        },
        profiledAt: new Date(),
      })
      .returning();

    expect((await service.get(old?.id ?? ''))?.profile).toEqual({
      version: 2,
      market: { country: 'IN', language: 'en-IN', currency: 'INR' },
      categories: [{ name: 'Watches', role: 'core', priceRange: { min: 1200, max: 18000 } }],
      audience: null,
    });
  });

  test('returns null when no scan has that id', async () => {
    const service = createScan(db, { resolve: stay, runAgents: idle, check: allow });

    expect(await service.get('11111111-1111-4111-8111-111111111111')).toBeNull();
  });

  test('returns a failed scan with its error', async () => {
    const blocked = answer({
      allowed: false,
      errorKind: 'robots_disallowed',
      errorMessage: 'Blocked.',
    });
    const service = createScan(db, { resolve: stay, runAgents: idle, check: blocked });
    const failed = await service.create({ url: 'https://example-watches.in' });

    expect(await service.get(failed.id)).toMatchObject({
      status: 'failed',
      errorKind: 'robots_disallowed',
    });
  });
});

describe('createScan().create reading the store in the background', () => {
  const india = { country: 'IN', language: 'en-IN', currency: 'INR' };
  const identity = {
    name: 'Example Watches',
    description: 'Sells watches for shoppers in India.',
  };
  const categories = [
    {
      name: 'Watches',
      role: 'core' as const,
      pages: ['https://example-watches.in/collections/watches'],
      priceText: { min: 'MRP ₹45,000', max: 'MRP ₹45,000' },
      priceRange: { min: 45_000, max: 45_000 },
    },
  ];

  const results = { identity, market: india, categories, audience: null };

  // A service whose background runs are collected, so a test can wait for them to finish.
  const setup = (runAgents: RunAgents) => {
    const runs: Promise<void>[] = [];
    const service = createScan(db, {
      resolve: stay,
      check: allow,
      runAgents,
      background: (run) => runs.push(run),
    });
    const settled = async () => {
      await Promise.all(runs);
      const [saved] = await service.list();
      return saved;
    };
    return { service, runs, settled };
  };

  test('returns the scan as loading without waiting for the agents', async () => {
    let release: () => void = () => undefined;
    const { service, runs } = setup(
      () =>
        new Promise((resolve) => {
          release = () => resolve(results);
        }),
    );

    const scan = await service.create({ url: 'https://example-watches.in/shop' });

    expect(scan).toMatchObject({ status: 'loading', canonicalUrl: 'https://example-watches.in' });
    expect(scan).not.toHaveProperty('agents');
    expect(runs).toHaveLength(1);
    release();
    await Promise.all(runs);
  });

  test('saves the scan as ready with its name, description and profile', async () => {
    const ran: string[] = [];
    const { service, settled } = setup(async (origin) => {
      ran.push(origin);
      return results;
    });

    await service.create({ url: 'https://example-watches.in/shop' });
    const saved = await settled();

    expect(ran).toEqual(['https://example-watches.in']);
    expect(saved).toMatchObject({
      status: 'ready',
      name: 'Example Watches',
      description: 'Sells watches for shoppers in India.',
      profile: {
        version: 2,
        market: india,
        categories: [{ name: 'Watches', role: 'core', priceRange: { min: 45_000, max: 45_000 } }],
        audience: null,
      },
    });
    expect(saved?.profiledAt).toBeInstanceOf(Date);
  });

  test('saves the scan as failed when the homepage cannot be read', async () => {
    const { service, settled } = setup(async () => {
      throw new ScanError('unreachable', 'Could not read the homepage (http_error).');
    });

    await service.create({ url: 'https://example-watches.in' });

    expect(await settled()).toMatchObject({
      status: 'failed',
      errorKind: 'unreachable',
      errorMessage: 'Could not read the homepage (http_error).',
      profile: null,
    });
  });

  test('saves the scan as failed when the model call fails', async () => {
    const { service, settled } = setup(async () => {
      throw new Error('xAI is down');
    });

    await service.create({ url: 'https://example-watches.in' });
    const saved = await settled();

    expect(saved).toMatchObject({ status: 'failed', errorKind: 'model_failed' });
    expect(saved?.failedAt).toBeInstanceOf(Date);
  });

  test('saves the scan as failed when the answers do not make a valid profile', async () => {
    const { service, settled } = setup(async () => ({ ...results, categories: [] }));

    await service.create({ url: 'https://example-watches.in' });

    expect(await settled()).toMatchObject({ status: 'failed', errorKind: 'invalid_output' });
  });

  test('leaves a scan alone that finished before the agents did', async () => {
    let release: () => void = () => undefined;
    const { service, runs } = setup(
      () =>
        new Promise((resolve) => {
          release = () => resolve(results);
        }),
    );
    const scan = await service.create({ url: 'https://example-watches.in' });
    await db
      .update(schema.scans)
      .set({ status: 'failed', errorKind: 'model_failed', failedAt: new Date() })
      .where(eq(schema.scans.id, scan.id));

    release();
    await Promise.all(runs);
    const [saved] = await service.list();

    expect(saved).toMatchObject({ status: 'failed', name: null, profile: null });
  });

  test('does not run the agents for a blocked store', async () => {
    const blocked = answer({
      allowed: false,
      errorKind: 'robots_disallowed',
      errorMessage: "The store's robots.txt blocks NullCommerceBot. Allow it to run a scan.",
    });
    let ran = false;

    const scan = await createScan(db, {
      resolve: stay,
      check: blocked,
      runAgents: async () => {
        ran = true;
        return { identity, market: india, categories, audience: null };
      },
    }).create({ url: 'https://example-watches.in' });

    expect(ran).toBe(false);
    expect(scan).toMatchObject({ status: 'failed' });
  });
});

describe('createScan().create resolving the address', () => {
  test('saves the address the store redirects to on the same site', async () => {
    const checked: string[] = [];
    const toWww = async (): Promise<ResolvedOrigin> => ({
      ok: true,
      origin: 'https://www.houseofem5.com',
    });

    const scan = await createScan(db, {
      resolve: toWww,
      runAgents: idle,
      check: async (origin) => {
        checked.push(origin);
        return allow();
      },
    }).create({ url: 'https://houseofem5.com' });

    expect(scan).toMatchObject({ canonicalUrl: 'https://www.houseofem5.com', status: 'loading' });
    expect(checked).toEqual(['https://www.houseofem5.com']);
  });

  test('saves the scan as failed when the store redirects to another domain', async () => {
    const elsewhere = async (): Promise<ResolvedOrigin> => ({
      ok: false,
      errorKind: 'redirected_elsewhere',
      errorMessage:
        'https://www.snitch.co.in redirects to https://www.snitch.com. Scan that address instead.',
    });
    let checked = false;

    const scan = await createScan(db, {
      resolve: elsewhere,
      check: async () => {
        checked = true;
        return allow();
      },
    }).create({ url: 'https://www.snitch.co.in' });

    expect(scan).toMatchObject({
      canonicalUrl: 'https://www.snitch.co.in',
      status: 'failed',
      errorKind: 'redirected_elsewhere',
    });
    expect(checked).toBe(false);
  });
});
