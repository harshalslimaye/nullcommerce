import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import {
  type PersonaWriterOutput,
  personaSchema,
  type Sentiment,
  type StoreProfile,
} from '@nullcommerce/shared';
import { eq } from 'drizzle-orm';
import { createLocations } from '../../src/services/locations';
import { createPaymentMethods } from '../../src/services/payment-methods';
import {
  createPersonas,
  type PersonaServiceOptions,
  reviewCounts,
} from '../../src/services/personas';
import { createReviews } from '../../src/services/reviews';
import { createTemplates } from '../../src/services/templates';

const { countries, locations, paymentMethods, personas, reviews, scans, templates } = schema;

const profile = (overrides: Partial<StoreProfile> = {}): StoreProfile => ({
  version: 1,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [{ name: 'Luggage', role: 'core', priceRange: { min: 1000, max: 100_000 } }],
  ...overrides,
});

const written = (pastExperiences: number): PersonaWriterOutput => ({
  product_preferences: ['Lightweight', 'Durable wheels'],
  constraints: ['Must state its dimensions', 'Must have a lock'],
  past_experiences: Array.from({ length: pastExperiences }, (_, i) => `Experience ${i + 1}.`),
  about_you: 'You have been let down by photos.',
  how_you_shop: '- You search first.',
});

// Writes what the reviews call for, so the writer stub needs no model.
const writer: NonNullable<PersonaServiceOptions['writePersona']> = async (input) =>
  written(input.reviews.length);

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

const addScan = async (values: Partial<typeof scans.$inferInsert> = {}) => {
  const [scan] = await db
    .insert(scans)
    .values({
      canonicalUrl: 'https://store.example',
      status: 'ready',
      profile: profile(),
      ...values,
    })
    .returning();
  return scan?.id ?? '';
};

beforeEach(async () => {
  await resetTestDb(db);

  const [india] = await db
    .insert(countries)
    .values({ name: 'India', iso: 'IN', paymentMethodsBasis: 'specific' })
    .returning();
  const countryId = india?.id ?? '';

  await db.insert(paymentMethods).values({
    countryId,
    code: 'upi',
    type: 'realtime_bank',
    label: 'UPI',
    branded: true,
    position: 1,
    source: 'test',
  });
  await db.insert(locations).values([
    { countryId, city: 'Testpur', region: 'Test State', postalCode: '411001', source: 'test' },
    { countryId, city: 'Otherabad', region: 'Test State', postalCode: '560001', source: 'test' },
  ]);
  await db.insert(templates).values(
    Array.from({ length: 6 }, (_, i) => ({
      age: 30 + i,
      gender: i % 2 === 0 ? ('female' as const) : ('male' as const),
      occupation: 'Registered nurses',
      maritalStatus: 'married' as const,
      children: 1,
      incomeLevel: 'middle' as const,
      source: 'test',
    })),
  );
  const sentiments: Sentiment[] = ['negative', 'neutral', 'positive'];
  await db
    .insert(reviews)
    .values(
      sentiments.flatMap((sentiment) =>
        [1, 2, 3].map((n) => ({ text: `A ${sentiment} review ${n}`, sentiment, source: 'test' })),
      ),
    );
});

afterAll(() => db.$client.end());

// A service whose background runs can be waited for.
const setup = (overrides: Partial<PersonaServiceOptions> = {}) => {
  const runs: Promise<void>[] = [];
  const service = createPersonas(db, {
    locations: createLocations(db),
    paymentMethods: createPaymentMethods(db),
    reviews: createReviews(db),
    templates: createTemplates(db),
    writePersona: writer,
    background: (run) => runs.push(run),
    ...overrides,
  });
  return { service, settled: () => Promise.all(runs) };
};

const saved = () => db.select().from(personas);

describe('reviewCounts', () => {
  test.each<[Sentiment, Record<Sentiment, number>]>([
    ['negative', { negative: 2, neutral: 0, positive: 1 }],
    ['neutral', { negative: 1, neutral: 1, positive: 1 }],
    ['positive', { negative: 1, neutral: 0, positive: 2 }],
  ])('counts three reviews when the third is %s', (third, counts) => {
    expect(reviewCounts(third)).toEqual(counts);
  });
});

describe('createPersonas().create', () => {
  test('saves the shoppers as loading and returns them', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    const result = await service.create(scanId, { count: 4 });

    if (!result.ok) throw new Error(result.error);
    expect(result.personas).toHaveLength(4);
    for (const persona of result.personas) {
      expect(persona).toMatchObject({
        scanId,
        status: 'loading',
        persona: null,
        description: null,
      });
      expect(persona.templateId).toBeString();
    }
    await settled();
  });

  test('finishes each shopper as ready, with a valid document and description', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, { count: 4 });
    await settled();

    const rows = await saved();
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.status).toBe('ready');
      expect(personaSchema.safeParse(row.persona).success).toBe(true);
      expect(row.description).toContain('## About you');
      expect(row.persona?.identity.country).toBe('IN');
      expect(row.persona?.past_experiences).toHaveLength(3);
    }
  });

  test('never uses a template twice in a scan, and copies it into the document', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, { count: 6 });
    await settled();

    const rows = await saved();
    expect(new Set(rows.map((row) => row.templateId)).size).toBe(6);
    const ages = new Map((await db.select().from(templates)).map((row) => [row.id, row.age]));
    for (const row of rows) {
      expect(row.persona?.identity.age).toBe(ages.get(row.templateId ?? '') ?? -1);
    }
  });

  test('splits the devices evenly across the scan', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, { count: 6 });
    await settled();

    const devices = (await saved()).map((row) => row.persona?.digital_behavior.device_type);
    expect(devices.filter((device) => device === 'mobile')).toHaveLength(3);
    expect(devices.filter((device) => device === 'desktop')).toHaveLength(3);
  });

  test('gives the writer three different reviews, with one negative and one positive', async () => {
    const scanId = await addScan();
    const seen: { text: string; sentiment: Sentiment }[][] = [];
    const { service, settled } = setup({
      writePersona: async (input) => {
        seen.push(input.reviews);
        return written(input.reviews.length);
      },
    });

    await service.create(scanId, { count: 6 });
    await settled();

    expect(seen).toHaveLength(6);
    for (const picked of seen) {
      const sentiment = picked.map((review) => review.sentiment);
      expect(picked).toHaveLength(3);
      expect(new Set(picked.map((review) => review.text)).size).toBe(3);
      expect(sentiment).toContain('negative');
      expect(sentiment).toContain('positive');
    }
  });

  test('uses the scan’s country, and the merchant’s when it is given', async () => {
    const scanId = await addScan({
      profile: profile({ market: { country: null, language: null, currency: 'INR' } }),
    });
    const { service, settled } = setup();

    const result = await service.create(scanId, { country: 'IN', count: 1 });
    await settled();

    expect(result.ok).toBe(true);
    expect((await saved())[0]?.persona?.identity.country).toBe('IN');
  });

  test('a failed writer call fails only that shopper, with its reason', async () => {
    const scanId = await addScan();
    let calls = 0;
    const { service, settled } = setup({
      writePersona: async (input) => {
        calls += 1;
        if (calls === 2) throw new Error('No answer from the model');
        return written(input.reviews.length);
      },
    });

    await service.create(scanId, { count: 4 });
    await settled();

    const rows = await saved();
    expect(rows.filter((row) => row.status === 'ready')).toHaveLength(3);
    const [failed] = rows.filter((row) => row.status === 'failed');
    expect(failed).toMatchObject({
      errorKind: 'writing_failed',
      errorMessage: 'No answer from the model',
      persona: null,
      description: null,
    });
    expect(failed?.failedAt).toBeInstanceOf(Date);
  });

  test('fails a shopper when the writer’s text breaks personaSchema', async () => {
    const scanId = await addScan();
    const { service, settled } = setup({
      writePersona: async () => ({ ...written(1), past_experiences: ['a'.repeat(401)] }),
    });

    await service.create(scanId, { count: 1 });
    await settled();

    expect((await saved())[0]?.status).toBe('failed');
  });

  test('writes at most three shoppers at a time', async () => {
    const scanId = await addScan();
    let running = 0;
    let most = 0;
    const { service, settled } = setup({
      writePersona: async (input) => {
        running += 1;
        most = Math.max(most, running);
        await Bun.sleep(5);
        running -= 1;
        return written(input.reviews.length);
      },
    });

    await service.create(scanId, { count: 6 });
    await settled();

    expect(most).toBe(3);
  });

  test('keeps saved values when locations are reloaded', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();
    await service.create(scanId, { count: 2 });
    await settled();
    const before = await saved();

    await db.delete(locations);
    await db.delete(paymentMethods);

    expect(await saved()).toEqual(before);
  });

  test('refuses a second request', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, { count: 2 });
    const second = await service.create(scanId, { count: 2 });
    await settled();

    expect(second).toEqual({ ok: false, error: 'personas_exist' });
    expect(await saved()).toHaveLength(2);
  });

  test('lets only one of two requests at the same time create personas', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    const results = await Promise.all([
      service.create(scanId, { count: 2 }),
      service.create(scanId, { count: 2 }),
    ]);
    await settled();

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await saved()).toHaveLength(2);
  });

  describe('creates nothing when', () => {
    const refused = async (
      error: string,
      scan: Partial<typeof scans.$inferInsert>,
      request: { country?: string; count: number } = { count: 2 },
      overrides: Partial<PersonaServiceOptions> = {},
    ) => {
      const scanId = await addScan(scan);
      const { service, settled } = setup(overrides);

      expect(await service.create(scanId, request)).toEqual({ ok: false, error } as never);
      await settled();
      expect(await saved()).toEqual([]);
    };

    test('the scan does not exist', async () => {
      const { service } = setup();

      expect(await service.create('11111111-1111-4111-8111-111111111111', { count: 1 })).toEqual({
        ok: false,
        error: 'not_found',
      });
    });

    test('the scan is loading', () =>
      refused('scan_not_ready', { status: 'loading', profile: null }));

    test('the scan failed', () =>
      refused('scan_not_ready', {
        status: 'failed',
        profile: null,
        errorKind: 'blocked',
        failedAt: new Date(),
      }));

    test('no model is configured', () =>
      refused('model_unavailable', {}, { count: 2 }, { writePersona: undefined }));

    test('the scan found no country and none is given', () =>
      refused('country_required', {
        profile: profile({ market: { country: null, language: null, currency: 'INR' } }),
      }));

    test('the scan’s country is not supported', () =>
      refused('unsupported_country', {
        profile: profile({ market: { country: 'US', language: 'en', currency: 'USD' } }),
      }));

    test('the merchant picks a country that is not supported', () =>
      refused('unsupported_country', {}, { country: 'US', count: 2 }));

    test('no category has a price', () =>
      refused('no_priced_categories', {
        profile: profile({
          categories: [{ name: 'Luggage', role: 'core', priceRange: null }],
        }),
      }));

    test('there are too few templates', () => refused('data_unavailable', {}, { count: 7 }));

    test('there are no locations', async () => {
      await db.delete(locations);
      await refused('data_unavailable', {});
    });

    test('there are no payment methods', async () => {
      await db.delete(paymentMethods);
      await refused('data_unavailable', {});
    });
  });
});

describe('createPersonas().listForScan', () => {
  test('returns only that scan’s shoppers, ordered by id', async () => {
    const scanId = await addScan();
    const otherId = await addScan({ canonicalUrl: 'https://other.example' });
    const { service, settled } = setup();
    await service.create(scanId, { count: 3 });
    await service.create(otherId, { count: 1 });
    await settled();

    const rows = await service.listForScan(scanId);

    expect(rows).toHaveLength(3);
    expect(rows?.every((row) => row.scanId === scanId)).toBe(true);
    const ids = rows?.map((row) => row.id) ?? [];
    expect(ids).toEqual([...ids].sort());
  });

  test('returns an empty list for a scan with no shoppers', async () => {
    const scanId = await addScan();

    expect(await setup().service.listForScan(scanId)).toEqual([]);
  });

  test('returns null for an unknown scan', async () => {
    const { service } = setup();

    expect(await service.listForScan('11111111-1111-4111-8111-111111111111')).toBeNull();
  });
});

describe('createPersonas().get', () => {
  test('returns one shopper', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();
    await service.create(scanId, { count: 1 });
    await settled();
    const [row] = await saved();

    expect(await service.get(row?.id ?? '')).toEqual(row ?? null);
  });

  test('returns null for an unknown shopper', async () => {
    const { service } = setup();

    expect(await service.get('11111111-1111-4111-8111-111111111111')).toBeNull();
  });
});

test('deleting a scan removes its shoppers', async () => {
  const scanId = await addScan();
  const { service, settled } = setup();
  await service.create(scanId, { count: 1 });
  await settled();

  await db.delete(scans).where(eq(scans.id, scanId));

  expect(await saved()).toEqual([]);
});
