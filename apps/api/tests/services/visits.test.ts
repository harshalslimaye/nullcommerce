import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import type { PersonaFacts, PersonaWriterOutput, StoreProfile } from '@nullcommerce/shared';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { buildPersona } from '../../src/lib/description';
import { type RunVisit, VisitError, type VisitJob } from '../../src/lib/visit-runner';
import { createVisits, type VisitServiceOptions } from '../../src/services/visits';

const { messages, personas, scans, screenshots } = schema;
const origin = 'https://coins.example';

const profile: StoreProfile = {
  version: 2,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [{ name: 'Coins', role: 'core', priceRange: { min: 1000, max: 10_000 } }],
  audience: null,
};

const facts: PersonaFacts = {
  version: 2,
  identity: {
    name: 'Neha Kulkarni',
    age: 34,
    gender: 'female',
    occupation: 'Registered nurses',
    marital_status: 'married',
    children: 1,
    income_level: 'upper_middle',
    country: 'IN',
    city: 'Pune',
    region: 'Maharashtra',
    zip: '411001',
  },
  digital_behavior: {
    device_type: 'mobile',
    payment_preference: 'upi',
    browsing: { max_products_opened: 10, max_pages: 20 },
  },
  mission: {
    product_interest: 'Coins',
    budget: { min: 2000, max: 4000, currency: 'INR' },
    needed_within_days: 5,
    must_confirm: ['delivery_date', 'reviews', 'returns_policy'],
  },
};

const written: PersonaWriterOutput = {
  product_preferences: ['Hallmarked', 'Gift box'],
  constraints: ['At least 10 g', 'Pure silver'],
  past_experiences: ['Bought a coin that tarnished.'],
  about_you: 'You check purity.',
  how_you_shop: '- You compare two or three coins.',
};

let db: Db;
let dir: string;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);
  dir = await mkdtemp(join(tmpdir(), 'nc-visits-'));
});

afterAll(async () => {
  await db.$client.end();
});

const addScan = async (values: Partial<typeof scans.$inferInsert> = {}) => {
  const [scan] = await db
    .insert(scans)
    .values({ canonicalUrl: origin, status: 'ready', profile, ...values })
    .returning();
  return scan?.id ?? '';
};

const addShoppers = async (scanId: string, count: number, values = {}) => {
  const { persona, description } = buildPersona(facts, written);
  return db
    .insert(personas)
    .values(
      Array.from({ length: count }, () => ({
        scanId,
        status: 'ready' as const,
        persona,
        description,
        ...values,
      })),
    )
    .returning();
};

// A visit that writes a thought and an issue with a screenshot, then decides.
const goodVisit: RunVisit = async (job, save) => {
  await save([
    {
      message: {
        role: 'persona',
        type: 'info',
        text: 'Looking for a coin.',
        url: null,
        data: null,
      },
      screenshots: [],
    },
    {
      message: {
        role: 'persona',
        type: 'content_issue',
        text: 'It says 10 kg.',
        url: `${job.origin}/products/coin`,
        data: { fixable: true },
      },
      screenshots: [{ caption: 'Silver coin', image: Buffer.from('jpeg bytes') }],
    },
  ]);
  return { outcome: 'not_buying', pagesLoaded: 3, productsOpened: 1 };
};

// A service whose background runs can be waited for.
const setup = (options: Partial<VisitServiceOptions> = {}) => {
  const runs: Promise<void>[] = [];
  const service = createVisits(db, {
    runVisit: goodVisit,
    screenshotsDir: dir,
    background: (run) => runs.push(run),
    ...options,
  });
  return { service, settled: () => Promise.all(runs) };
};

const visitsOf = (scanId: string) =>
  db.select().from(personas).where(eq(personas.scanId, scanId)).orderBy(asc(personas.id));

describe('createVisits().start', () => {
  test('queues every ready shopper, runs them, and saves how each ended', async () => {
    const scanId = await addScan();
    await addShoppers(scanId, 2);
    const jobs: VisitJob[] = [];
    const { service, settled } = setup({
      runVisit: async (job, save) => {
        jobs.push(job);
        return goodVisit(job, save);
      },
    });

    expect(await service.start(scanId)).toEqual({ ok: true, queued: 2 });
    await settled();

    const rows = await visitsOf(scanId);
    expect(rows.map((row) => [row.visitStatus, row.visitOutcome])).toEqual([
      ['finished', 'not_buying'],
      ['finished', 'not_buying'],
    ]);
    expect(rows[0]?.visitStartedAt).toBeInstanceOf(Date);
    expect(jobs[0]).toMatchObject({
      origin,
      device: 'mobile',
      country: 'IN',
      postalCode: '411001',
      limits: { maxPages: 20, maxProductsOpened: 10 },
    });
    expect(jobs[0]?.description).toContain('Neha');
  });

  test('saves the messages in order, with screenshot files', async () => {
    const scanId = await addScan();
    const [shopper] = await addShoppers(scanId, 1);
    const { service, settled } = setup();

    await service.start(scanId);
    await settled();

    const saved = await db
      .select()
      .from(messages)
      .where(eq(messages.personaId, shopper?.id ?? ''))
      .orderBy(asc(messages.id));
    expect(saved.map((message) => message.type)).toEqual(['info', 'content_issue']);

    const [shot] = await db.select().from(screenshots);
    expect(shot).toMatchObject({ messageId: saved[1]?.id, caption: 'Silver coin' });
    expect(await readFile(join(dir, shot?.filename ?? ''), 'utf8')).toBe('jpeg bytes');
  });

  test('saves a failed visit with its reason, keeping what it wrote', async () => {
    const scanId = await addScan();
    await addShoppers(scanId, 1);
    const { service, settled } = setup({
      runVisit: async (job, save) => {
        await goodVisit(job, save);
        throw new VisitError('robots_disallowed', 'The store now blocks us.');
      },
    });

    await service.start(scanId);
    await settled();

    const [row] = await visitsOf(scanId);
    expect(row).toMatchObject({
      visitStatus: 'failed',
      visitErrorKind: 'robots_disallowed',
      visitErrorMessage: 'The store now blocks us.',
    });
    expect(row?.visitFinishedAt).toBeInstanceOf(Date);
    expect(await db.select().from(messages)).toHaveLength(2);
  });

  test('never saves a raw error', async () => {
    const scanId = await addScan();
    await addShoppers(scanId, 1);
    const { service, settled } = setup({
      runVisit: async () => {
        throw new Error('secret request details');
      },
    });

    await service.start(scanId);
    await settled();

    const [row] = await visitsOf(scanId);
    expect(row).toMatchObject({ visitErrorKind: 'visit_failed' });
    expect(row?.visitErrorMessage).not.toContain('secret');
  });

  test('gives each shopper one visit: a repeat runs only failed ones, after deleting what they wrote', async () => {
    const scanId = await addScan();
    await addShoppers(scanId, 2);
    let calls = 0;
    const { service, settled } = setup({
      runVisit: async (job, save) => {
        calls += 1;
        const call = calls;
        await goodVisit(job, save);
        if (call === 1) throw new Error('down');
        return { outcome: 'would_buy', pagesLoaded: 2, productsOpened: 1 };
      },
    });
    await service.start(scanId);
    await settled();
    expect(await readdir(dir)).toHaveLength(2);

    expect(await service.start(scanId)).toEqual({ ok: true, queued: 1 });
    await settled();

    const rows = await visitsOf(scanId);
    expect(rows.map((row) => row.visitStatus)).toEqual(['finished', 'finished']);
    // The failed visit's messages and file were replaced by the new visit's.
    expect(await db.select().from(messages)).toHaveLength(4);
    expect(await readdir(dir)).toHaveLength(2);

    expect(await service.start(scanId)).toEqual({ ok: true, queued: 0 });
  });

  test.each([
    ['store_not_verified', { requireVerifiedStore: true }],
    ['model_unavailable', { runVisit: undefined }],
    ['screenshots_unavailable', { screenshotsDir: undefined }],
  ] as const)('refuses with %s', async (error, options) => {
    const scanId = await addScan();
    await addShoppers(scanId, 1);
    const { service } = setup(options);

    expect(await service.start(scanId)).toEqual({ ok: false, error });
    const [row] = await visitsOf(scanId);
    expect(row?.visitStatus).toBeNull();
  });

  test('needs a ready scan with ready shoppers', async () => {
    const { service } = setup();
    const noShoppers = await addScan();
    const loading = await addScan({ status: 'loading', profile: null });

    expect(await service.start('00000000-0000-4000-8000-000000000000')).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(await service.start(loading)).toEqual({ ok: false, error: 'scan_not_ready' });
    expect(await service.start(noShoppers)).toEqual({ ok: false, error: 'no_shoppers' });
  });

  test('runs no more visits at once than allowed', async () => {
    const scanId = await addScan();
    await addShoppers(scanId, 3);
    let running = 0;
    let most = 0;
    const { service, settled } = setup({
      maxConcurrentVisits: 1,
      runVisit: async (job, save) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return goodVisit(job, save);
      },
    });

    await service.start(scanId);
    await settled();

    expect(most).toBe(1);
  });
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});
