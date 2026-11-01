import { describe, expect, test } from 'bun:test';
import { defaultTop } from '../../src/schemas/odata';
import { listReviewsQuerySchema, parseReviewFilter } from '../../src/schemas/review-filter';

const filters = (input: string) => {
  const parsed = parseReviewFilter(input);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.filters;
};

const error = (input: string) => {
  const parsed = parseReviewFilter(input);
  return parsed.ok ? undefined : parsed.message;
};

describe('parseReviewFilter', () => {
  test('accepts an empty expression', () => {
    expect(filters('')).toEqual([]);
  });

  test('parses a sentiment comparison', () => {
    expect(filters("sentiment eq 'negative'")).toEqual([
      { field: 'sentiment', operator: 'eq', value: 'negative' },
    ]);
    expect(filters("sentiment ne 'positive'")).toEqual([
      { field: 'sentiment', operator: 'ne', value: 'positive' },
    ]);
  });

  test('parses a category comparison, including null', () => {
    expect(filters("category eq 'apparel'")).toEqual([
      { field: 'category', operator: 'eq', value: 'apparel' },
    ]);
    expect(filters("category eq 'home_goods'")).toHaveLength(1);
    expect(filters('category eq null')).toEqual([
      { field: 'category', operator: 'eq', value: null },
    ]);
    expect(filters('category ne null')).toEqual([
      { field: 'category', operator: 'ne', value: null },
    ]);
  });

  test('parses a source comparison', () => {
    expect(filters("source eq 'amazon-fine-food-reviews'")).toEqual([
      { field: 'source', operator: 'eq', value: 'amazon-fine-food-reviews' },
    ]);
  });

  test('joins comparisons with and', () => {
    expect(
      filters("sentiment eq 'negative' and category eq 'food' and source eq 'a'"),
    ).toHaveLength(3);
  });

  test('rejects an unknown property, including the review text', () => {
    expect(error("text eq 'x'")).toBe("Unknown property 'text'");
    expect(error('rating eq 3')).toBe("Unknown property 'rating'");
  });

  test('rejects an operator other than eq and ne', () => {
    expect(error("sentiment gt 'negative'")).toContain('Expected one of eq, ne');
  });

  test('rejects an unknown sentiment or an unquoted one', () => {
    expect(error("sentiment eq 'angry'")).toContain('must be one of');
    expect(error('sentiment eq negative')).toContain('must be one of');
    expect(error('sentiment eq null')).toContain('must be one of');
  });

  test('rejects a malformed or unquoted category', () => {
    expect(error("category eq 'Apparel'")).toContain("'category' must be null or");
    expect(error("category eq 'home goods'")).toContain("'category' must be null or");
    expect(error('category eq apparel')).toContain("'category' must be null or");
    expect(error('category eq 3')).toContain("'category' must be null or");
  });

  test('rejects an empty or unquoted source, and null', () => {
    expect(error("source eq ''")).toContain("'source' must be compared");
    expect(error('source eq amazon')).toContain("'source' must be compared");
    expect(error('source eq null')).toContain("'source' must be compared");
  });

  test('rejects or, a dangling and, and a missing value', () => {
    expect(error("sentiment eq 'negative' or category eq null")).toBe(
      "Expected 'and' but found 'or'",
    );
    expect(error("sentiment eq 'negative' and")).toBe("Expected a comparison after 'and'");
    expect(error('sentiment eq')).toContain('Expected a value');
  });
});

describe('listReviewsQuerySchema', () => {
  const filterParam = '$filter';
  const topParam = '$top';
  const skipParam = '$skip';

  test('accepts an empty query, with the default page', () => {
    expect(listReviewsQuerySchema.parse({})).toEqual({ filters: [], top: defaultTop, skip: 0 });
  });

  test('parses $filter, $top and $skip', () => {
    const query = listReviewsQuerySchema.parse({
      [filterParam]: "sentiment eq 'negative'",
      [topParam]: '25',
      [skipParam]: '50',
    });

    expect(query).toEqual({
      filters: [{ field: 'sentiment', operator: 'eq', value: 'negative' }],
      top: 25,
      skip: 50,
    });
  });

  test('reports a bad expression against $filter', () => {
    const result = listReviewsQuerySchema.safeParse({ [filterParam]: 'text eq 1' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['$filter']);
  });

  test('rejects a bad $top or $skip, and any other parameter', () => {
    expect(listReviewsQuerySchema.safeParse({ [topParam]: '1001' }).success).toBe(false);
    expect(listReviewsQuerySchema.safeParse({ [skipParam]: '-1' }).success).toBe(false);
    expect(listReviewsQuerySchema.safeParse({ sentiment: 'negative' }).success).toBe(false);
  });
});
