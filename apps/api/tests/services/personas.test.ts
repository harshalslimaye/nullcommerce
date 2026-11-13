import { setTimeout } from 'node:timers/promises';
import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import {
  type AudienceFilters,
  type Persona,
  type PersonaWriterOutput,
  personaSchema,
  type Sentiment,
  type StoreProfile,
} from '@nullcommerce/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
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
  version: 2,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [{ name: 'Luggage', role: 'core', priceRange: { min: 1000, max: 100_000 } }],
  audience: null,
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
      expect(persona.templateId).toBeTypeOf('string');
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

  test('reads a scan saved with an older profile version', async () => {
    const { audience: _, ...fields } = profile();
    const scanId = await addScan({ profile: { ...fields, version: 1 } });
    const { service, settled } = setup();

    const result = await service.create(scanId, { count: 2 });
    await settled();

    expect(result.ok).toBe(true);
    expect((await saved()).map(({ status }) => status)).toEqual(['ready', 'ready']);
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
        await setTimeout(5);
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

  describe('a second request', () => {
    // A service whose writer fails while `failing` is on, and counts its calls.
    const flaky = (failing: (call: number) => boolean) => {
      const state = { calls: 0, on: true };
      const { service, settled } = setup({
        writePersona: async (input) => {
          state.calls += 1;
          if (state.on && failing(state.calls)) throw new Error('No answer from the model');
          return written(input.reviews.length);
        },
      });
      return { service, settled, state };
    };

    test('writes only the failed shoppers again, and leaves the rest as they were', async () => {
      const scanId = await addScan();
      const { service, settled, state } = flaky((call) => call === 2);
      await service.create(scanId, { count: 4 });
      await settled();
      const before = await saved();
      const failedBefore = before.find((row) => row.status === 'failed');
      state.on = false;
      state.calls = 0;

      const second = await service.create(scanId, { count: 4 });

      expect(second.ok && second.personas.map((row) => row.id)).toEqual(
        before.map((row) => row.id).sort(),
      );
      expect(second.ok && second.personas.find((row) => row.id === failedBefore?.id)).toMatchObject(
        { status: 'loading', errorKind: null, errorMessage: null, failedAt: null },
      );
      await settled();

      const after = await saved();
      expect(state.calls).toBe(1);
      expect(after).toHaveLength(4);
      expect(after.every((row) => row.status === 'ready')).toBe(true);
      expect(after.find((row) => row.id === failedBefore?.id)?.templateId).toBe(
        failedBefore?.templateId ?? '',
      );
      for (const row of before.filter(({ status }) => status === 'ready')) {
        expect(after.find(({ id }) => id === row.id)).toEqual(row);
      }
    });

    test('does nothing when every shopper is ready', async () => {
      const scanId = await addScan();
      const { service, settled, state } = flaky(() => false);
      await service.create(scanId, { count: 2 });
      await settled();
      const before = await saved();
      state.calls = 0;

      const second = await service.create(scanId, { count: 5 });
      await settled();

      expect(second.ok && second.personas).toHaveLength(2);
      expect(state.calls).toBe(0);
      expect(await saved()).toEqual(expect.arrayContaining(before));
      expect(await saved()).toHaveLength(2);
    });

    test('does nothing without a model when every shopper is ready', async () => {
      const scanId = await addScan();
      const first = setup();
      await first.service.create(scanId, { count: 2 });
      await first.settled();

      const second = await setup({ writePersona: undefined }).service.create(scanId, { count: 2 });

      expect(second.ok).toBe(true);
    });

    test('leaves a shopper that is still loading alone', async () => {
      const scanId = await addScan();
      await db.insert(personas).values({ scanId });
      const { service, settled, state } = flaky(() => false);

      const second = await service.create(scanId, { count: 2 });
      await settled();

      expect(second.ok && second.personas).toHaveLength(1);
      expect(state.calls).toBe(0);
      expect(await saved()).toMatchObject([{ status: 'loading' }]);
    });

    test('ignores the count, so a scan keeps its number of shoppers', async () => {
      const scanId = await addScan();
      const { service, settled, state } = flaky((call) => call === 1);
      await service.create(scanId, { count: 2 });
      await settled();
      state.on = false;

      await service.create(scanId, { count: 5 });
      await settled();

      expect(await saved()).toHaveLength(2);
    });

    test('keeps the scan’s devices split evenly', async () => {
      const scanId = await addScan();
      const { service, settled, state } = flaky((call) => call <= 3);
      await service.create(scanId, { count: 6 });
      await settled();
      state.on = false;

      await service.create(scanId, { count: 6 });
      await settled();

      const devices = (await saved()).map((row) => row.persona?.digital_behavior.device_type);
      expect(devices.filter((device) => device === 'mobile')).toHaveLength(3);
      expect(devices.filter((device) => device === 'desktop')).toHaveLength(3);
    });

    test('follows the country of the shoppers already finished', async () => {
      const scanId = await addScan({
        profile: profile({ market: { country: null, language: 'en-IN', currency: 'INR' } }),
      });
      const { service, settled, state } = flaky((call) => call === 1);
      await service.create(scanId, { country: 'IN', count: 2 });
      await settled();
      state.on = false;

      const second = await service.create(scanId, { count: 2 });
      await settled();

      expect(second.ok).toBe(true);
      expect((await saved()).map((row) => row.persona?.identity.country)).toEqual(['IN', 'IN']);
    });

    test('a shopper that fails again stays failed, with the new reason', async () => {
      const scanId = await addScan();
      let reason = 'First reason';
      const { service, settled } = setup({
        writePersona: async () => {
          throw new Error(reason);
        },
      });
      await service.create(scanId, { count: 1 });
      await settled();
      reason = 'Second reason';

      await service.create(scanId, { count: 1 });
      await settled();

      expect(await saved()).toMatchObject([{ status: 'failed', errorMessage: 'Second reason' }]);
    });

    test('lets only one of two requests at the same time write a failed shopper again', async () => {
      const scanId = await addScan();
      const { service, settled, state } = flaky((call) => call === 1);
      await service.create(scanId, { count: 1 });
      await settled();
      state.on = false;
      state.calls = 0;

      await Promise.all([
        service.create(scanId, { count: 1 }),
        service.create(scanId, { count: 1 }),
      ]);
      await settled();

      expect(state.calls).toBe(1);
    });

    test('changes nothing when no model is configured', async () => {
      const scanId = await addScan();
      const { service, settled } = flaky((call) => call === 1);
      await service.create(scanId, { count: 1 });
      await settled();

      const second = await setup({ writePersona: undefined }).service.create(scanId, { count: 1 });

      expect(second).toEqual({ ok: false, error: 'model_unavailable' });
      expect(await saved()).toMatchObject([{ status: 'failed' }]);
    });

    test('changes nothing when a failed shopper’s template is gone', async () => {
      const scanId = await addScan();
      const { service, settled, state } = flaky(() => true);
      await service.create(scanId, { count: 1 });
      await settled();
      await db.delete(templates);
      state.on = false;

      const second = await service.create(scanId, { count: 1 });
      await settled();

      expect(second).toEqual({ ok: false, error: 'data_unavailable' });
      expect(await saved()).toMatchObject([{ status: 'failed' }]);
    });
  });

  test('two requests at the same time create the shoppers only once', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    const results = await Promise.all([
      service.create(scanId, { count: 2 }),
      service.create(scanId, { count: 2 }),
    ]);
    await settled();

    expect(results.every((result) => result.ok)).toBe(true);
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

// The templates are six 30 to 35 year olds, women at the even ages and men at the odd, all middle
// income; the luggage range is ₹1,000 to ₹1,00,000.
describe('createPersonas().create with an audience', () => {
  const everyone: AudienceFilters = { age: null, gender: null, incomeLevels: null };
  const readyPersonas = async () =>
    (await saved()).flatMap(({ persona }) => (persona ? [persona] : []));
  const savedAudience = async (scanId: string) =>
    (await db.select().from(scans).where(eq(scans.id, scanId)))[0]?.shopperAudience;

  test('draws only from the merchant’s audience, and saves it on the scan', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();
    const audience = { ...everyone, age: { min: 32, max: 35 }, gender: 'female' as const };

    await service.create(scanId, { count: 2, audience });
    await settled();

    const shoppers = await readyPersonas();
    expect(shoppers.map(({ identity }) => identity.age).sort()).toEqual([32, 34]);
    expect(shoppers.every(({ identity }) => identity.gender === 'female')).toBe(true);
    expect(await savedAudience(scanId)).toEqual({ ...audience, widened: [] });
  });

  test('uses the audience the scan suggested when the merchant gives none', async () => {
    const scanId = await addScan({
      profile: profile({
        audience: {
          ...everyone,
          gender: 'male',
          reason: 'The store sells only men’s luggage.',
          pages: ['https://store.example/'],
        },
      }),
    });
    const { service, settled } = setup();

    await service.create(scanId, { count: 3 });
    await settled();

    const shoppers = await readyPersonas();
    expect(shoppers).toHaveLength(3);
    expect(shoppers.every(({ identity }) => identity.gender === 'male')).toBe(true);
    expect(await savedAudience(scanId)).toEqual({ ...everyone, gender: 'male', widened: [] });
  });

  test('lets the merchant clear the suggestion with no filters', async () => {
    const scanId = await addScan({
      profile: profile({
        audience: { ...everyone, gender: 'male', reason: 'Men’s luggage.', pages: [] },
      }),
    });
    const { service, settled } = setup();

    await service.create(scanId, { count: 4, audience: everyone });
    await settled();

    expect(new Set((await readyPersonas()).map(({ identity }) => identity.gender))).toEqual(
      new Set(['female', 'male']),
    );
    expect(await savedAudience(scanId)).toEqual({ ...everyone, widened: [] });
  });

  test('saves no filters when there is no audience at all', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, { count: 2 });
    await settled();

    expect(await savedAudience(scanId)).toEqual({ ...everyone, widened: [] });
  });

  test('saves what the draw had to widen', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, {
      count: 2,
      audience: { ...everyone, age: { min: 60, max: 80 } },
    });
    await settled();

    expect(await savedAudience(scanId)).toEqual({ ...everyone, widened: ['age'] });
  });

  test('splits budgets over the audience’s income levels', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();

    await service.create(scanId, {
      count: 2,
      audience: { ...everyone, incomeLevels: ['middle', 'upper_middle', 'high'] },
    });
    await settled();

    for (const { mission } of await readyPersonas()) {
      // Middle income is the cheapest of three bands, not the middle of five (₹6,300–16,000).
      expect(mission.budget).toEqual({ min: 1000, max: 4600, currency: 'INR' });
    }
  });

  test('a retry keeps the audience the shoppers were first drawn from', async () => {
    const scanId = await addScan();
    const state = { calls: 0, on: true };
    const { service, settled } = setup({
      writePersona: async (input) => {
        state.calls += 1;
        if (state.on && state.calls === 1) throw new Error('No answer from the model');
        return written(input.reviews.length);
      },
    });
    await service.create(scanId, {
      count: 2,
      audience: { ...everyone, incomeLevels: ['middle', 'upper_middle'] },
    });
    await settled();
    state.on = false;

    await service.create(scanId, { count: 2, audience: everyone });
    await settled();

    const shoppers = await readyPersonas();
    expect(shoppers).toHaveLength(2);
    for (const { mission } of shoppers) {
      expect(mission.budget).toEqual({ min: 1000, max: 10_000, currency: 'INR' });
    }
    expect(await savedAudience(scanId)).toEqual({
      ...everyone,
      incomeLevels: ['middle', 'upper_middle'],
      widened: [],
    });
  });

  test('budgets over every income level for a scan with no saved audience', async () => {
    const scanId = await addScan();
    const { service, settled } = setup({
      writePersona: async () => {
        throw new Error('No answer from the model');
      },
    });
    await service.create(scanId, { count: 1 });
    await settled();
    // As a scan whose shoppers were created before audiences existed.
    await db.update(scans).set({ shopperAudience: null }).where(eq(scans.id, scanId));

    const { service: retrying, settled: retried } = setup();
    await retrying.create(scanId, { count: 1 });
    await retried();

    const [shopper] = await readyPersonas();
    expect(shopper?.mission.budget).toEqual({ min: 6300, max: 16_000, currency: 'INR' });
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

  test('saves new shoppers with the region of their location', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();
    await service.create(scanId, { count: 1 });
    await settled();
    const [row] = await saved();

    expect(row?.persona).toMatchObject({ version: 2, identity: { region: 'Test State' } });
  });

  test('returns a shopper saved as version 1 as the current version', async () => {
    const scanId = await addScan();
    const { service, settled } = setup();
    await service.create(scanId, { count: 1 });
    await settled();
    const [row] = await saved();
    const current = row?.persona;
    if (!row || !current) throw new Error('No shopper saved');
    const { region: _, ...identity } = current.identity;
    await db
      .update(personas)
      .set({ persona: { ...current, version: 1, identity } as unknown as Persona })
      .where(eq(personas.id, row.id));

    expect((await service.get(row.id))?.persona).toEqual({
      ...current,
      identity: { ...current.identity, region: null },
    });
    expect((await service.listForScan(scanId))?.[0]?.persona?.identity.region).toBeNull();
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
