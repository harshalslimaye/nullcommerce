import { describe, expect, test } from 'bun:test';
import { defaultTop, maxTop } from '../../src/schemas/odata';
import { listTemplatesQuerySchema, parseTemplateFilter } from '../../src/schemas/template-filter';

const filters = (input: string) => {
  const parsed = parseTemplateFilter(input);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.filters;
};

const error = (input: string) => {
  const parsed = parseTemplateFilter(input);
  return parsed.ok ? undefined : parsed.message;
};

describe('parseTemplateFilter', () => {
  test('accepts an empty expression', () => {
    expect(filters('')).toEqual([]);
    expect(filters('   ')).toEqual([]);
  });

  test('parses a number comparison', () => {
    expect(filters('age ge 25')).toEqual([{ field: 'age', operator: 'ge', value: 25 }]);
  });

  test('parses every comparison operator', () => {
    for (const operator of ['eq', 'ne', 'gt', 'ge', 'lt', 'le'] as const) {
      expect(filters(`children ${operator} 2`)).toEqual([
        { field: 'children', operator, value: 2 },
      ]);
    }
  });

  test('parses a string comparison', () => {
    expect(filters("gender eq 'female'")).toEqual([
      { field: 'gender', operator: 'eq', value: 'female' },
    ]);
    expect(filters("maritalStatus ne 'widowed'")).toEqual([
      { field: 'maritalStatus', operator: 'ne', value: 'widowed' },
    ]);
    expect(filters("incomeLevel eq 'upper_middle'")).toEqual([
      { field: 'incomeLevel', operator: 'eq', value: 'upper_middle' },
    ]);
  });

  test('joins comparisons with and', () => {
    expect(filters("age ge 25 and age le 40 and gender eq 'female'")).toEqual([
      { field: 'age', operator: 'ge', value: 25 },
      { field: 'age', operator: 'le', value: 40 },
      { field: 'gender', operator: 'eq', value: 'female' },
    ]);
  });

  test('ignores extra whitespace', () => {
    expect(filters("  age   ge  25   and   gender eq   'male' ")).toHaveLength(2);
  });

  test('rejects an unknown property', () => {
    expect(error('height gt 3')).toBe("Unknown property 'height'");
    expect(error('occupation eq 3')).toBe("Unknown property 'occupation'");
  });

  test('rejects an unknown operator', () => {
    expect(error('age between 3')).toContain('Expected one of');
    expect(error('age')).toContain('Expected one of');
  });

  test('rejects a missing value', () => {
    expect(error('age ge')).toContain('Expected a value');
  });

  test('rejects a number that is not whole', () => {
    expect(error('age ge 25.5')).toContain('whole number');
    expect(error("age ge '25'")).toContain('whole number');
    expect(error('age ge abc')).toContain('whole number');
  });

  test('rejects an unknown enum value', () => {
    expect(error("gender eq 'robot'")).toContain("must be one of 'female', 'male'");
    expect(error("maritalStatus eq 'single'")).toContain('must be one of');
    expect(error("incomeLevel eq 'rich'")).toContain('must be one of');
  });

  test('rejects an unquoted or numeric enum value', () => {
    expect(error('gender eq female')).toContain('must be one of');
    expect(error('gender eq 1')).toContain('must be one of');
  });

  test('rejects an order comparison on an enum', () => {
    expect(error("incomeLevel gt 'low'")).toBe("'incomeLevel' only supports eq and ne");
  });

  test('rejects or, not and parentheses', () => {
    expect(error('age ge 25 or age le 40')).toBe("Expected 'and' but found 'or'");
    expect(error('not age ge 25')).toContain("Unknown property 'not'");
    expect(error('(age ge 25)')).toBe('Expected a property name');
  });

  test('rejects a dangling and', () => {
    expect(error('age ge 25 and')).toBe("Expected a comparison after 'and'");
  });

  test('rejects two comparisons without and', () => {
    expect(error('age ge 25 age le 40')).toBe("Expected 'and' but found 'age'");
  });

  test('rejects a string that is never closed', () => {
    expect(error("gender eq 'female")).toBeDefined();
  });
});

describe('listTemplatesQuerySchema', () => {
  const filterParam = '$filter';
  const topParam = '$top';
  const skipParam = '$skip';
  const orderbyParam = '$orderby';

  test('accepts an empty query, with the default page', () => {
    expect(listTemplatesQuerySchema.parse({})).toEqual({ filters: [], top: defaultTop, skip: 0 });
  });

  test('parses $filter into filters', () => {
    const query = listTemplatesQuerySchema.parse({
      [filterParam]: "age ge 25 and gender eq 'female'",
    });

    expect(query.filters).toEqual([
      { field: 'age', operator: 'ge', value: 25 },
      { field: 'gender', operator: 'eq', value: 'female' },
    ]);
  });

  test('parses $top and $skip into numbers', () => {
    const query = listTemplatesQuerySchema.parse({ [topParam]: '25', [skipParam]: '50' });

    expect(query).toMatchObject({ top: 25, skip: 50 });
  });

  test('accepts $top of 0 and of the maximum', () => {
    expect(listTemplatesQuerySchema.parse({ [topParam]: '0' }).top).toBe(0);
    expect(listTemplatesQuerySchema.parse({ [topParam]: String(maxTop) }).top).toBe(maxTop);
  });

  test('rejects a $top above the maximum', () => {
    const result = listTemplatesQuerySchema.safeParse({ [topParam]: String(maxTop + 1) });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['$top']);
  });

  test('rejects a $top or $skip that is not a whole number', () => {
    for (const value of ['-1', '1.5', 'abc', '', ' 5', '1e3']) {
      expect(listTemplatesQuerySchema.safeParse({ [topParam]: value }).success).toBe(false);
      expect(listTemplatesQuerySchema.safeParse({ [skipParam]: value }).success).toBe(false);
    }
  });

  test('rejects a $skip too large to be a safe integer', () => {
    const result = listTemplatesQuerySchema.safeParse({ [skipParam]: '9'.repeat(30) });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['$skip']);
  });

  test('reports a bad expression against $filter', () => {
    const result = listTemplatesQuerySchema.safeParse({ [filterParam]: 'height gt 3' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['$filter']);
  });

  test('rejects any other parameter', () => {
    expect(listTemplatesQuerySchema.safeParse({ minAge: '25' }).success).toBe(false);
    expect(listTemplatesQuerySchema.safeParse({ [orderbyParam]: 'age' }).success).toBe(false);
  });
});
