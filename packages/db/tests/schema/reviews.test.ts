import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { reviews } from '../../src/schema/reviews';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const review = {
  text: 'The shoes looked different from the photographs, especially the colour.',
  category: 'apparel',
  sentiment: 'negative',
  source: 'test-source',
} as const;

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

// Inserts through raw SQL so a value the TypeScript enums forbid can still reach the database.
function insertRaw(overrides: Record<string, unknown>) {
  const row = {
    text: 'A perfectly good review of some length.',
    category: 'apparel',
    sentiment: 'positive',
    source: 'test-source',
    ...overrides,
  };

  return db.execute(sql`
    insert into reviews (text, category, sentiment, source)
    values (${row.text}, ${row.category}, ${row.sentiment}, ${row.source})
  `);
}

describe('reviews', () => {
  test('saves and returns a review unchanged, with a generated id', async () => {
    const [saved] = await db.insert(reviews).values(review).returning();

    expect(saved).toMatchObject(review);
    expect(saved?.id).toBeTypeOf('string');
  });

  test('allows a null category', async () => {
    const [saved] = await db
      .insert(reviews)
      .values({ ...review, category: null })
      .returning();

    expect(saved?.category).toBeNull();
  });

  test('accepts text of 2000 characters', async () => {
    expect(await violatedConstraint(insertRaw({ text: 'a'.repeat(2000) }))).toBeUndefined();
  });

  test('rejects text over 2000 characters', async () => {
    expect(await violatedConstraint(insertRaw({ text: 'a'.repeat(2001) }))).toBe(
      'reviews_text_check',
    );
  });

  test('rejects blank text', async () => {
    expect(await violatedConstraint(insertRaw({ text: '   ' }))).toBe('reviews_text_check');
  });

  test('rejects a malformed category', async () => {
    for (const category of ['Apparel', 'home goods', 'home-goods', '_home', '']) {
      expect(await violatedConstraint(insertRaw({ category }))).toBe('reviews_category_check');
    }
  });

  test('accepts a category made of several words', async () => {
    expect(await violatedConstraint(insertRaw({ category: 'home_goods' }))).toBeUndefined();
  });

  test('rejects an unknown sentiment', async () => {
    expect(await violatedConstraint(insertRaw({ sentiment: 'angry' }))).toBe(
      'reviews_sentiment_check',
    );
  });

  test('rejects a blank source', async () => {
    expect(await violatedConstraint(insertRaw({ source: '   ' }))).toBe('reviews_source_check');
  });

  test('has an index matching what reviews are filtered by', async () => {
    const rows = await db.execute<{ indexdef: string }>(
      sql`select indexdef from pg_indexes where tablename = 'reviews' and indexname = 'reviews_sentiment_category_idx'`,
    );

    expect(rows[0]?.indexdef).toContain('(sentiment, category)');
  });
});
