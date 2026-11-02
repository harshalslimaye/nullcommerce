import { describe, expect, test } from 'bun:test';
import { defaultTop } from '../../src/schemas/odata';
import {
  listPaymentMethodsQuerySchema,
  parsePaymentMethodFilter,
} from '../../src/schemas/payment-filter';

const filters = (input: string) => {
  const parsed = parsePaymentMethodFilter(input);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.filters;
};

const error = (input: string) => {
  const parsed = parsePaymentMethodFilter(input);
  return parsed.ok ? undefined : parsed.message;
};

describe('parsePaymentMethodFilter', () => {
  test('accepts an empty expression', () => {
    expect(filters('')).toEqual([]);
  });

  test('parses a country comparison', () => {
    expect(filters("country eq 'IN'")).toEqual([{ field: 'country', operator: 'eq', value: 'IN' }]);
    expect(filters("country ne 'US'")).toEqual([{ field: 'country', operator: 'ne', value: 'US' }]);
  });

  test('parses a code comparison', () => {
    expect(filters("code eq 'credit_card'")).toEqual([
      { field: 'code', operator: 'eq', value: 'credit_card' },
    ]);
  });

  test('parses a type comparison', () => {
    expect(filters("type eq 'wallet'")).toEqual([
      { field: 'type', operator: 'eq', value: 'wallet' },
    ]);
  });

  test('parses a branded comparison', () => {
    expect(filters('branded eq true')).toEqual([{ field: 'branded', operator: 'eq', value: true }]);
    expect(filters('branded ne false')).toEqual([
      { field: 'branded', operator: 'ne', value: false },
    ]);
  });

  test('parses a source comparison', () => {
    expect(filters("source eq 'heuristic, unverified'")).toEqual([
      { field: 'source', operator: 'eq', value: 'heuristic, unverified' },
    ]);
  });

  test('joins comparisons with and', () => {
    expect(filters("country eq 'IN' and type eq 'card' and branded eq false")).toHaveLength(3);
  });

  test('rejects an unknown property, including the label', () => {
    expect(error("label eq 'UPI'")).toBe("Unknown property 'label'");
    expect(error('position eq 1')).toBe("Unknown property 'position'");
  });

  test('rejects an operator other than eq and ne', () => {
    expect(error("country gt 'IN'")).toContain('Expected one of eq, ne');
  });

  test('rejects a malformed or unquoted country', () => {
    expect(error("country eq 'in'")).toContain("'country' must be");
    expect(error("country eq 'IND'")).toContain("'country' must be");
    expect(error('country eq IN')).toContain("'country' must be");
  });

  test('rejects a malformed or unquoted code', () => {
    expect(error("code eq 'Apple Pay'")).toContain("'code' must be");
    expect(error('code eq upi')).toContain("'code' must be");
  });

  test('rejects an unknown or unquoted type', () => {
    expect(error("type eq 'crypto'")).toContain("'type' must be one of");
    expect(error('type eq wallet')).toContain("'type' must be one of");
  });

  test('rejects a branded value other than true or false', () => {
    expect(error("branded eq 'true'")).toBe("'branded' must be true or false");
    expect(error('branded eq 1')).toBe("'branded' must be true or false");
    expect(error('branded eq null')).toBe("'branded' must be true or false");
  });

  test('rejects an empty or unquoted source', () => {
    expect(error("source eq ''")).toContain("'source' must be compared");
    expect(error('source eq heuristic')).toContain("'source' must be compared");
  });

  test('rejects or, a dangling and, and a missing value', () => {
    expect(error("country eq 'IN' or country eq 'US'")).toBe("Expected 'and' but found 'or'");
    expect(error("country eq 'IN' and")).toBe("Expected a comparison after 'and'");
    expect(error('country eq')).toContain('Expected a value');
  });
});

describe('listPaymentMethodsQuerySchema', () => {
  const filterParam = '$filter';
  const topParam = '$top';
  const skipParam = '$skip';

  test('accepts an empty query, with the default page', () => {
    expect(listPaymentMethodsQuerySchema.parse({})).toEqual({
      filters: [],
      top: defaultTop,
      skip: 0,
    });
  });

  test('parses $filter, $top and $skip', () => {
    const query = listPaymentMethodsQuerySchema.parse({
      [filterParam]: "country eq 'IN'",
      [topParam]: '25',
      [skipParam]: '50',
    });

    expect(query).toEqual({
      filters: [{ field: 'country', operator: 'eq', value: 'IN' }],
      top: 25,
      skip: 50,
    });
  });

  test('reports a bad expression against $filter', () => {
    const result = listPaymentMethodsQuerySchema.safeParse({ [filterParam]: 'label eq 1' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['$filter']);
  });

  test('rejects a bad $top or $skip, and any other parameter', () => {
    expect(listPaymentMethodsQuerySchema.safeParse({ [topParam]: '1001' }).success).toBe(false);
    expect(listPaymentMethodsQuerySchema.safeParse({ [skipParam]: '-1' }).success).toBe(false);
    expect(listPaymentMethodsQuerySchema.safeParse({ country: 'IN' }).success).toBe(false);
  });
});
