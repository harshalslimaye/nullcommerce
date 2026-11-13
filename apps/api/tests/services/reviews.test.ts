import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import type { ReviewFilter, Sentiment } from '@nullcommerce/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createReviews } from '../../src/services/reviews';

type NewReview = typeof schema.reviews.$inferInsert;

const review = (overrides: Partial<NewReview> & { text: string }): NewReview => ({
  category: 'apparel',
  sentiment: 'negative',
  source: 'test',
  ...overrides,
});

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

const texts = (rows: { text: string }[]) => rows.map((row) => row.text);

describe('createReviews().list', () => {
  beforeEach(async () => {
    await db
      .insert(schema.reviews)
      .values([
        review({ text: 'apparel negative' }),
        review({ text: 'apparel positive', sentiment: 'positive' }),
        review({ text: 'food negative', category: 'food', source: 'other' }),
        review({ text: 'generic neutral', category: null, sentiment: 'neutral' }),
      ]);
  });

  const list = (filters: ReviewFilter[] = [], page: { top?: number; skip?: number } = {}) =>
    createReviews(db).list({ filters, top: 100, skip: 0, ...page });

  const sentiment = (operator: 'eq' | 'ne', value: Sentiment): ReviewFilter => ({
    field: 'sentiment',
    operator,
    value,
  });
  const category = (operator: 'eq' | 'ne', value: string | null): ReviewFilter => ({
    field: 'category',
    operator,
    value,
  });
  const source = (operator: 'eq' | 'ne', value: string): ReviewFilter => ({
    field: 'source',
    operator,
    value,
  });

  test('returns every review, ordered by id, when no filter is given', async () => {
    const rows = await list();
    const ids = rows.map((row) => row.id);

    expect(rows).toHaveLength(4);
    expect(ids).toEqual([...ids].sort());
  });

  test('returns the saved fields', async () => {
    const [row] = await list([sentiment('eq', 'neutral')]);

    expect(row).toMatchObject({ text: 'generic neutral', category: null, source: 'test' });
    expect(row?.id).toBeTypeOf('string');
  });

  test('filters by sentiment with eq and ne', async () => {
    expect(texts(await list([sentiment('eq', 'positive')]))).toEqual(['apparel positive']);
    expect(await list([sentiment('ne', 'negative')])).toHaveLength(2);
  });

  test('filters by category with eq', async () => {
    expect(texts(await list([category('eq', 'food')]))).toEqual(['food negative']);
  });

  test('matches only uncategorised reviews for category eq null, and the rest for ne null', async () => {
    expect(texts(await list([category('eq', null)]))).toEqual(['generic neutral']);
    expect(await list([category('ne', null)])).toHaveLength(3);
  });

  test('keeps uncategorised reviews when a category is excluded', async () => {
    expect(texts(await list([category('ne', 'apparel')])).sort()).toEqual([
      'food negative',
      'generic neutral',
    ]);
  });

  test('filters by source with eq and ne', async () => {
    expect(texts(await list([source('eq', 'other')]))).toEqual(['food negative']);
    expect(await list([source('ne', 'other')])).toHaveLength(3);
  });

  test('combines filters with AND', async () => {
    expect(texts(await list([sentiment('eq', 'negative'), category('eq', 'apparel')]))).toEqual([
      'apparel negative',
    ]);
    expect(await list([sentiment('eq', 'positive'), category('eq', 'food')])).toEqual([]);
  });

  test('pages through the reviews without overlap or gaps', async () => {
    const everything = await list();
    const pages = [
      ...(await list([], { top: 3, skip: 0 })),
      ...(await list([], { top: 3, skip: 3 })),
    ];

    expect(pages.map((row) => row.id)).toEqual(everything.map((row) => row.id));
  });

  test('returns an empty array for top 0 or a skip past the end', async () => {
    expect(await list([], { top: 0 })).toEqual([]);
    expect(await list([], { skip: 10 })).toEqual([]);
  });

  test('throws for a top or skip out of range', async () => {
    await expect(list([], { top: 1001 })).rejects.toThrow(RangeError);
    await expect(list([], { top: -1 })).rejects.toThrow(RangeError);
    await expect(list([], { top: 1.5 })).rejects.toThrow(RangeError);
    await expect(list([], { skip: -1 })).rejects.toThrow(RangeError);
  });
});

describe('createReviews().pick', () => {
  beforeEach(async () => {
    await db
      .insert(schema.reviews)
      .values([
        ...Array.from({ length: 20 }, (_, i) => review({ text: `apparel ${i}` })),
        ...Array.from({ length: 2 }, (_, i) => review({ text: `generic ${i}`, category: null })),
        ...Array.from({ length: 2 }, (_, i) => review({ text: `food ${i}`, category: 'food' })),
        review({ text: 'a positive one', sentiment: 'positive' }),
      ]);
  });

  const pick = (query: Partial<Parameters<ReturnType<typeof createReviews>['pick']>[0]> = {}) =>
    createReviews(db).pick({
      sentiment: 'negative',
      category: 'apparel',
      count: 3,
      seed: 'persona-1',
      ...query,
    });

  test('returns count reviews of the asked sentiment', async () => {
    const rows = await pick({ count: 5 });

    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.sentiment === 'negative')).toBe(true);
  });

  test('returns the same reviews for the same arguments', async () => {
    expect((await pick()).map((row) => row.id)).toEqual((await pick()).map((row) => row.id));
  });

  test('returns different reviews for another seed', async () => {
    const first = (await pick({ count: 5 })).map((row) => row.id);
    const second = (await pick({ count: 5, seed: 'persona-2' })).map((row) => row.id);

    expect(second).not.toEqual(first);
  });

  test('puts the asked category first, then uncategorised, then the rest', async () => {
    const rows = await pick({ count: 10 });
    const groups = rows.map((row) => row.category ?? 'none');

    expect(groups.slice(0, 10)).toEqual(Array(10).fill('apparel'));

    const all = await pick({ count: 10, category: 'food' });
    expect(all.map((row) => row.category ?? 'none').slice(0, 4)).toEqual([
      'food',
      'food',
      'none',
      'none',
    ]);
    expect(all[4]?.category).toBe('apparel');
  });

  test('prefers uncategorised reviews when no category is asked for', async () => {
    const rows = await pick({ category: null, count: 3 });

    expect(rows.map((row) => row.category).slice(0, 2)).toEqual([null, null]);
    expect(rows[2]?.category).not.toBeNull();
  });

  test('never repeats a review and returns fewer when the table has fewer', async () => {
    const rows = await pick({ sentiment: 'positive', count: 10 });

    expect(rows).toHaveLength(1);
    const many = await pick({ count: 10 });
    expect(new Set(many.map((row) => row.id)).size).toBe(many.length);
  });

  test('returns an empty array for count 0', async () => {
    expect(await pick({ count: 0 })).toEqual([]);
  });

  test('throws for an invalid count, seed or sentiment', async () => {
    await expect(pick({ count: 11 })).rejects.toThrow(RangeError);
    await expect(pick({ count: -1 })).rejects.toThrow(RangeError);
    await expect(pick({ count: 1.5 })).rejects.toThrow(RangeError);
    await expect(pick({ seed: '   ' })).rejects.toThrow(RangeError);
    await expect(pick({ sentiment: 'angry' as 'negative' })).rejects.toThrow(RangeError);
  });
});
