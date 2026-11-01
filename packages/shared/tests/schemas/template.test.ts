import { describe, expect, test } from 'bun:test';
import { type Template, templateSchema } from '../../src/schemas/template';

const validTemplate: Template = {
  age: 52,
  gender: 'male',
  occupation: 'Graphic designers',
  marital_status: 'married',
  children: 1,
  income_level: 'middle',
  source: 'manual',
};

describe('templateSchema', () => {
  test('accepts a complete template', () => {
    expect(templateSchema.parse(validTemplate)).toEqual(validTemplate);
  });

  test('accepts a null occupation', () => {
    expect(templateSchema.safeParse({ ...validTemplate, occupation: null }).success).toBe(true);
  });

  test('accepts a job title with spaces and slashes', () => {
    const occupation = 'Driver/sales workers and truck drivers';

    expect(templateSchema.parse({ ...validTemplate, occupation }).occupation).toBe(occupation);
  });

  test('rejects an age under 18', () => {
    expect(templateSchema.safeParse({ ...validTemplate, age: 17 }).success).toBe(false);
    expect(templateSchema.safeParse({ ...validTemplate, age: 34.5 }).success).toBe(false);
  });

  test('rejects negative or fractional children', () => {
    expect(templateSchema.safeParse({ ...validTemplate, children: -1 }).success).toBe(false);
    expect(templateSchema.safeParse({ ...validTemplate, children: 1.5 }).success).toBe(false);
  });

  test('rejects an unknown enum value', () => {
    expect(templateSchema.safeParse({ ...validTemplate, gender: 'robot' }).success).toBe(false);
    expect(templateSchema.safeParse({ ...validTemplate, marital_status: 'single' }).success).toBe(
      false,
    );
    expect(templateSchema.safeParse({ ...validTemplate, income_level: 'rich' }).success).toBe(
      false,
    );
  });

  test('rejects a blank occupation', () => {
    expect(templateSchema.safeParse({ ...validTemplate, occupation: '   ' }).success).toBe(false);
  });

  test('rejects the occupation none', () => {
    expect(templateSchema.safeParse({ ...validTemplate, occupation: 'none' }).success).toBe(false);
  });

  test('rejects a blank source', () => {
    expect(templateSchema.safeParse({ ...validTemplate, source: '   ' }).success).toBe(false);
  });

  test('rejects an unknown key', () => {
    expect(
      templateSchema.safeParse({ ...validTemplate, employment_status: 'retired' }).success,
    ).toBe(false);
  });
});
