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
    ...overrides,
  };

  return db.execute(sql`
    insert into personas (scan_id, status, persona, description, error_kind, failed_at)
    values (${scanId}, ${values.status}, ${values.persona}::jsonb,
      ${values.description}, ${values.errorKind}, ${values.failedAt})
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
