import { describe, expect, test } from 'vitest';
import {
  type AudienceFilters,
  audienceFiltersSchema,
  audienceSchema,
} from '../../src/schemas/audience';

const filters: AudienceFilters = {
  age: { min: 21, max: 45 },
  gender: null,
  incomeLevels: null,
};

const suggestion = {
  ...filters,
  reason: 'The store sells adult products and asks visitors to confirm they are over 18.',
  pages: ['https://example.in/'],
};

const accepts = (changes: Partial<AudienceFilters>) =>
  audienceFiltersSchema.safeParse({ ...filters, ...changes }).success;

describe('audienceFiltersSchema', () => {
  test('accepts no filters at all', () => {
    expect(accepts({ age: null })).toBe(true);
  });

  test('accepts each filter', () => {
    expect(
      audienceFiltersSchema.parse({
        age: { min: 25, max: 60 },
        gender: 'female',
        incomeLevels: ['middle', 'upper_middle', 'high'],
      }),
    ).toEqual({
      age: { min: 25, max: 60 },
      gender: 'female',
      incomeLevels: ['middle', 'upper_middle', 'high'],
    });
  });

  test('requires every filter, null when not filtered', () => {
    expect(audienceFiltersSchema.safeParse({ age: null }).success).toBe(false);
  });

  test.each([
    [{ min: 17, max: 40 }, 'starts under 18'],
    [{ min: 30, max: 81 }, 'ends over 80'],
    [{ min: 50, max: 30 }, 'is out of order'],
    [{ min: 20.5, max: 40 }, 'is not whole years'],
  ])('rejects an age range %o that %s', (age) => {
    expect(accepts({ age })).toBe(false);
  });

  test('lets the merchant set a narrow age range', () => {
    expect(accepts({ age: { min: 30, max: 35 } })).toBe(true);
  });

  test('rejects a gender the templates do not have', () => {
    expect(audienceFiltersSchema.safeParse({ ...filters, gender: 'other' }).success).toBe(false);
  });

  test.each([
    [['low', 'lower_middle']],
    [['middle', 'upper_middle', 'high']],
    [['low', 'lower_middle', 'middle', 'upper_middle', 'high']],
  ])('accepts adjacent income levels %o', (incomeLevels) => {
    expect(audienceFiltersSchema.safeParse({ ...filters, incomeLevels }).success).toBe(true);
  });

  test.each([
    [['high'], 'only one level'],
    [['low', 'high'], 'a gap'],
    [['high', 'upper_middle'], 'the wrong order'],
    [['middle', 'middle'], 'a repeat'],
    [[], 'no levels'],
  ])('rejects income levels %o with %s', (incomeLevels) => {
    expect(audienceFiltersSchema.safeParse({ ...filters, incomeLevels }).success).toBe(false);
  });
});

describe('audienceSchema', () => {
  test('accepts a suggestion with its reason and pages', () => {
    expect(audienceSchema.parse(suggestion)).toEqual(suggestion);
  });

  test('requires a suggested age range at least 20 years wide', () => {
    const narrow = audienceSchema.safeParse({ ...suggestion, age: { min: 25, max: 40 } });

    expect(narrow.success).toBe(false);
    expect(narrow.error?.issues[0]?.path).toEqual(['age']);
    expect(audienceSchema.safeParse({ ...suggestion, age: { min: 25, max: 45 } }).success).toBe(
      true,
    );
  });

  test('requires a reason', () => {
    expect(audienceSchema.safeParse({ ...suggestion, reason: '  ' }).success).toBe(false);
  });

  test('requires the pages to be addresses', () => {
    expect(audienceSchema.safeParse({ ...suggestion, pages: ['homepage'] }).success).toBe(false);
  });
});
