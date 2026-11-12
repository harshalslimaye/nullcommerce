import { type Persona, personaSchema } from '@nullcommerce/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { personas } from '../../src/schema/personas';
import { scans } from '../../src/schema/scans';
import { templates } from '../../src/schema/templates';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const document: Persona = personaSchema.parse({
  version: 2,
  identity: {
    name: 'Test Shopper',
    age: 34,
    gender: 'female',
    occupation: 'test_engineer',
    marital_status: 'married',
    children: 1,
    income_level: 'upper_middle',
    country: 'IN',
    city: 'Testpur',
    region: 'Test State',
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
    product_preferences: ['Lightweight'],
    constraints: ['Must state its dimensions'],
    must_confirm: ['reviews'],
  },
  past_experiences: ['Ordered shoes that looked different from the photos.'],
});

let db: Db;
let scanId: string;
let templateId: string;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);

  const [scan] = await db
    .insert(scans)
    .values({ canonicalUrl: 'https://store.example' })
    .returning();
  scanId = scan?.id ?? '';

  const [template] = await db
    .insert(templates)
    .values({
      age: 34,
      gender: 'female',
      maritalStatus: 'married',
      incomeLevel: 'upper_middle',
      source: 'test-source',
    })
    .returning();
  templateId = template?.id ?? '';
});

afterAll(() => db.$client.end());

const row = () => ({ scanId, templateId });

const ready = () => ({
  ...row(),
  status: 'ready' as const,
  persona: document,
  description: 'You are Test Shopper.\n\n## About you\nYou like photos.',
});

// Inserts through raw SQL so a value the TypeScript types forbid can still reach the database.
function insertRaw(overrides: Record<string, unknown>) {
  const values = {
    status: 'loading',
    persona: null,
    description: null,
    errorKind: null,
    failedAt: null,
    visitStatus: null,
    visitOutcome: null,
    visitErrorKind: null,
    visitStartedAt: null,
    visitFinishedAt: null,
    ...overrides,
  };

  return db.execute(sql`
    insert into personas (scan_id, status, persona, description, error_kind, failed_at,
      visit_status, visit_outcome, visit_error_kind, visit_started_at, visit_finished_at)
    values (${scanId}, ${values.status}, ${values.persona}::jsonb,
      ${values.description}, ${values.errorKind}, ${values.failedAt},
      ${values.visitStatus}, ${values.visitOutcome}, ${values.visitErrorKind},
      ${values.visitStartedAt}, ${values.visitFinishedAt})
  `);
}

describe('personas', () => {
  test('starts loading, with no document or description', async () => {
    const [saved] = await db.insert(personas).values(row()).returning();

    expect(saved).toMatchObject({
      ...row(),
      status: 'loading',
      persona: null,
      description: null,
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
    expect(saved?.id).toBeTypeOf('string');
  });

  test('saves a ready persona and returns its document and Markdown unchanged', async () => {
    const [saved] = await db.insert(personas).values(ready()).returning();

    expect(saved).toMatchObject(ready());
  });

  test('saves a failed persona with its reason', async () => {
    const failedAt = new Date();

    const [saved] = await db
      .insert(personas)
      .values({
        ...row(),
        status: 'failed',
        errorKind: 'writer_failed',
        errorMessage: 'No answer',
        failedAt,
      })
      .returning();

    expect(saved).toMatchObject({ status: 'failed', errorKind: 'writer_failed', failedAt });
  });

  test('rejects a template used twice in one scan', async () => {
    await db.insert(personas).values(row());

    const duplicate = db.insert(personas).values(row());

    expect(await violatedConstraint(duplicate)).toBe('personas_scan_template_key');
  });

  test('accepts the same template in two scans', async () => {
    const [other] = await db
      .insert(scans)
      .values({ canonicalUrl: 'https://other.example' })
      .returning();

    await db.insert(personas).values(row());
    await db.insert(personas).values({ ...row(), scanId: other?.id ?? '' });

    expect(await db.select().from(personas)).toHaveLength(2);
  });

  test('accepts several personas with no template in one scan', async () => {
    await db.insert(personas).values([{ scanId }, { scanId }]);

    expect(await db.select().from(personas)).toHaveLength(2);
  });

  test.each([
    ['an unknown status', { status: 'done' }, 'personas_status_check'],
    ['a document that is not an object', { persona: '[]' }, 'personas_persona_check'],
    ['an empty description', { description: ' ' }, 'personas_description_check'],
    [
      'ready with no document',
      { status: 'ready', description: 'Text' },
      'personas_ready_has_persona',
    ],
    ['ready with no description', { status: 'ready', persona: '{}' }, 'personas_ready_has_persona'],
    ['failed with no reason', { status: 'failed' }, 'personas_failed_has_error'],
    [
      'failed with no time',
      { status: 'failed', errorKind: 'writer_failed' },
      'personas_failed_has_error',
    ],
  ])('rejects %s', async (_, overrides, constraint) => {
    expect(await violatedConstraint(insertRaw(overrides))).toBe(constraint);
  });

  test('saves a finished visit with its outcome', async () => {
    const visit = {
      visitStatus: 'finished' as const,
      visitOutcome: 'ran_out_of_time' as const,
      visitStartedAt: new Date('2026-11-12T10:00:00Z'),
      visitFinishedAt: new Date('2026-11-12T10:05:00Z'),
    };

    const [saved] = await db
      .insert(personas)
      .values({ ...ready(), ...visit })
      .returning();

    expect(saved).toMatchObject(visit);
  });

  test('saves a failed visit with its reason', async () => {
    const visit = {
      visitStatus: 'failed' as const,
      visitErrorKind: 'interrupted',
      visitErrorMessage: 'The server restarted.',
      visitFinishedAt: new Date(),
    };

    const [saved] = await db
      .insert(personas)
      .values({ ...ready(), ...visit })
      .returning();

    expect(saved).toMatchObject(visit);
  });

  // A ready persona as raw SQL values, for the visit checks below.
  const readyRaw = {
    status: 'ready',
    persona: JSON.stringify(document),
    description: 'You are Test Shopper.',
  };
  // Strings, because raw SQL parameters do not take dates.
  const started = '2026-11-12T10:00:00Z';
  const finished = '2026-11-12T10:05:00Z';

  test.each([
    [
      'an unknown visit status',
      { ...readyRaw, visitStatus: 'paused' },
      'personas_visit_status_check',
    ],
    [
      'an unknown visit outcome',
      {
        ...readyRaw,
        visitStatus: 'finished',
        visitOutcome: 'maybe',
        visitStartedAt: started,
        visitFinishedAt: finished,
      },
      'personas_visit_outcome_check',
    ],
    [
      'an outcome before the visit finished',
      { ...readyRaw, visitStatus: 'running', visitOutcome: 'would_buy', visitStartedAt: started },
      'personas_visit_outcome_check',
    ],
    [
      'a visit by a shopper still being written',
      { visitStatus: 'queued' },
      'personas_visit_needs_ready',
    ],
    [
      'a running visit with no start time',
      { ...readyRaw, visitStatus: 'running' },
      'personas_visit_started_has_time',
    ],
    [
      'a finished visit with no outcome',
      { ...readyRaw, visitStatus: 'finished', visitStartedAt: started, visitFinishedAt: finished },
      'personas_visit_finished_has_outcome',
    ],
    [
      'a finished visit with no finish time',
      { ...readyRaw, visitStatus: 'finished', visitOutcome: 'not_buying', visitStartedAt: started },
      'personas_visit_finished_has_outcome',
    ],
    [
      'a failed visit with no reason',
      { ...readyRaw, visitStatus: 'failed', visitFinishedAt: finished },
      'personas_visit_failed_has_error',
    ],
  ])('rejects %s', async (_, overrides, constraint) => {
    expect(await violatedConstraint(insertRaw(overrides))).toBe(constraint);
  });

  test('accepts a queued visit with nothing else set', async () => {
    await insertRaw({ ...readyRaw, visitStatus: 'queued' });

    expect(await db.select().from(personas)).toHaveLength(1);
  });

  test('deletes a scan’s personas with the scan', async () => {
    await db.insert(personas).values(row());

    await db.delete(scans).where(eq(scans.id, scanId));

    expect(await db.select().from(personas)).toEqual([]);
  });

  test('keeps the persona when its template is deleted', async () => {
    await db.insert(personas).values(ready());

    await db.delete(templates).where(eq(templates.id, templateId));

    const [saved] = await db.select().from(personas);
    expect(saved?.templateId).toBeNull();
    expect(saved?.persona).toEqual(document);
  });
});
