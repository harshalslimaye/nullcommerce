import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import {
  type AudienceFilters,
  type ComparisonOperator,
  type ListTemplatesQuery,
  maxPersonaCount,
  type TemplateFilter,
} from '@nullcommerce/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createTemplates } from '../../src/services/templates';

const base = {
  gender: 'female',
  occupation: 'Graphic designers',
  maritalStatus: 'married',
  children: 1,
  incomeLevel: 'middle',
  source: 'test',
} as const;

// Three templates that differ on every filter, so each filter picks out a different subset.
type NewTemplate = typeof schema.templates.$inferInsert;

const young: NewTemplate = {
  ...base,
  age: 25,
  gender: 'male',
  maritalStatus: 'never_married',
  children: 0,
};
const middle: NewTemplate = { ...base, age: 40, incomeLevel: 'upper_middle', children: 2 };
const old: NewTemplate = {
  ...base,
  age: 70,
  maritalStatus: 'widowed',
  occupation: null,
  children: 3,
};

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);
  await db.insert(schema.templates).values([old, young, middle]);
});

afterAll(() => db.$client.end());

const ages = async (
  filters: ListTemplatesQuery['filters'],
  page: Partial<ListTemplatesQuery> = {},
) =>
  (await createTemplates(db).list({ filters, top: 100, skip: 0, ...page })).map(
    (template) => template.age,
  );

const age = (operator: ComparisonOperator, value: number): TemplateFilter => ({
  field: 'age',
  operator,
  value,
});
const children = (operator: ComparisonOperator, value: number): TemplateFilter => ({
  field: 'children',
  operator,
  value,
});

describe('createTemplates().list', () => {
  test('returns every template, youngest first, when no filter is given', async () => {
    expect(await ages([])).toEqual([25, 40, 70]);
  });

  test('returns the saved fields', async () => {
    const [first] = await createTemplates(db).list({ filters: [age('le', 25)], top: 100, skip: 0 });

    expect(first).toMatchObject(young);
    expect(first?.id).toBeTypeOf('string');
  });

  test('orders templates of the same age by id', async () => {
    await db.insert(schema.templates).values([middle, middle]);

    const rows = await createTemplates(db).list({ filters: [age('eq', 40)], top: 100, skip: 0 });
    const ids = rows.map((row) => row.id);

    expect(ids).toHaveLength(3);
    expect(ids).toEqual([...ids].sort());
  });

  test('applies each comparison operator to a number', async () => {
    expect(await ages([age('eq', 40)])).toEqual([40]);
    expect(await ages([age('ne', 40)])).toEqual([25, 70]);
    expect(await ages([age('gt', 40)])).toEqual([70]);
    expect(await ages([age('ge', 40)])).toEqual([40, 70]);
    expect(await ages([age('lt', 40)])).toEqual([25]);
    expect(await ages([age('le', 40)])).toEqual([25, 40]);
  });

  test('filters by children', async () => {
    expect(await ages([children('ge', 2)])).toEqual([40, 70]);
    expect(await ages([children('le', 2)])).toEqual([25, 40]);
  });

  test('filters by gender', async () => {
    expect(await ages([{ field: 'gender', operator: 'eq', value: 'male' }])).toEqual([25]);
    expect(await ages([{ field: 'gender', operator: 'ne', value: 'male' }])).toEqual([40, 70]);
  });

  test('filters by marital status', async () => {
    expect(await ages([{ field: 'maritalStatus', operator: 'eq', value: 'widowed' }])).toEqual([
      70,
    ]);
  });

  test('filters by income level', async () => {
    expect(await ages([{ field: 'incomeLevel', operator: 'eq', value: 'upper_middle' }])).toEqual([
      40,
    ]);
  });

  test('combines comparisons with AND', async () => {
    const female: TemplateFilter = { field: 'gender', operator: 'eq', value: 'female' };

    expect(await ages([age('ge', 30), female, children('le', 2)])).toEqual([40]);
  });

  test('returns an empty array when nothing matches', async () => {
    expect(await ages([age('gt', 80)])).toEqual([]);
    expect(await ages([age('ge', 50), age('le', 30)])).toEqual([]);
  });

  test('returns at most top templates', async () => {
    expect(await ages([], { top: 2 })).toEqual([25, 40]);
    expect(await ages([], { top: 0 })).toEqual([]);
  });

  test('skips the first skip templates', async () => {
    expect(await ages([], { skip: 1 })).toEqual([40, 70]);
    expect(await ages([], { skip: 3 })).toEqual([]);
  });

  test('combines top and skip into a page', async () => {
    expect(await ages([], { top: 1, skip: 1 })).toEqual([40]);
  });

  test('pages through a filtered set without overlap or gaps, even for equal ages', async () => {
    await db.insert(schema.templates).values([middle, middle, middle, middle]);
    const service = createTemplates(db);
    const filters = [age('ge', 40)];

    const seen: string[] = [];
    for (let skip = 0; skip < 10; skip += 2) {
      const page = await service.list({ filters, top: 2, skip });
      seen.push(...page.map((row) => row.id));
    }
    const everything = await service.list({ filters, top: 100, skip: 0 });

    expect(seen).toEqual(everything.map((row) => row.id));
    expect(new Set(seen).size).toBe(6);
  });
});

describe('createTemplates().byIds', () => {
  test('returns the templates with those ids, leaving out unknown ones', async () => {
    const service = createTemplates(db);
    const {
      templates: [first],
    } = await service.pick({ count: 1, seed: 'seed-a' });

    const found = await service.byIds([first?.id ?? '', '00000000-0000-4000-8000-000000000000']);

    expect(found.map(({ id }) => id)).toEqual([first?.id ?? '']);
  });

  test('returns nothing for no ids', async () => {
    expect(await createTemplates(db).byIds([])).toEqual([]);
  });
});

describe('createTemplates().pick', () => {
  const pick = async (count: number, seed = 'seed-a') =>
    (await createTemplates(db).pick({ count, seed })).templates;
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

  test('returns the same templates for the same seed', async () => {
    expect(ids(await pick(2))).toEqual(ids(await pick(2)));
  });

  test('never repeats a template', async () => {
    const picked = ids(await pick(3));

    expect(new Set(picked).size).toBe(3);
  });

  test('returns fewer when the table has fewer', async () => {
    expect(await pick(10)).toHaveLength(3);
  });

  test('gives some seed a different order', async () => {
    const orders = new Set<string>();
    for (let i = 0; i < 20; i += 1) orders.add(ids(await pick(3, `seed-${i}`)).join());

    expect(orders.size).toBeGreaterThan(1);
  });

  test('draws from every template, and says so, without an audience', async () => {
    expect(await createTemplates(db).pick({ count: 3, seed: 'seed-a' })).toMatchObject({
      audience: null,
      widened: [],
    });
  });

  test.each([
    ['a negative count', -1, 'seed'],
    ['a count above the maximum', maxPersonaCount + 1, 'seed'],
    ['a fractional count', 1.5, 'seed'],
    ['an empty seed', 1, ' '],
  ])('throws for %s', async (_, count, seed) => {
    await expect(createTemplates(db).pick({ count, seed })).rejects.toThrow(RangeError);
  });
});

describe('createTemplates().pick with an audience', () => {
  const everyone: AudienceFilters = { age: null, gender: null, incomeLevels: null };
  const pick = (count: number, audience: Partial<AudienceFilters>, seed = 'seed-a') =>
    createTemplates(db).pick({ count, seed, audience: { ...everyone, ...audience } });
  const drawnAges = (rows: { age: number }[]) => rows.map((row) => row.age).sort((a, b) => a - b);

  test('keeps to the age range, ends included', async () => {
    const drawn = await pick(2, { age: { min: 25, max: 40 } });

    expect(drawnAges(drawn.templates)).toEqual([25, 40]);
    expect(drawn.widened).toEqual([]);
  });

  test('keeps to one gender', async () => {
    expect(drawnAges((await pick(2, { gender: 'female' })).templates)).toEqual([40, 70]);
  });

  test('keeps to the income levels', async () => {
    const drawn = await pick(1, { incomeLevels: ['upper_middle', 'high'] });

    expect(drawnAges(drawn.templates)).toEqual([40]);
  });

  test('applies every filter together', async () => {
    const drawn = await pick(1, {
      age: { min: 30, max: 80 },
      gender: 'female',
      incomeLevels: ['low', 'lower_middle', 'middle'],
    });

    expect(drawnAges(drawn.templates)).toEqual([70]);
  });

  test('returns the same templates for the same seed and audience', async () => {
    const audience = { gender: 'female' as const };
    const first = await pick(1, audience);

    expect((await pick(1, audience)).templates).toEqual(first.templates);
  });

  test('says which audience it used when nothing was widened', async () => {
    const audience = { ...everyone, age: { min: 20, max: 50 } };

    expect((await pick(2, audience)).audience).toEqual(audience);
  });

  test('drops the age range first when too few templates match', async () => {
    const drawn = await pick(2, {
      age: { min: 20, max: 30 },
      incomeLevels: ['middle', 'upper_middle'],
    });

    expect(drawn.templates).toHaveLength(2);
    expect(drawn.audience).toEqual({ ...everyone, incomeLevels: ['middle', 'upper_middle'] });
    expect(drawn.widened).toEqual(['age']);
  });

  test('then drops the income levels', async () => {
    const drawn = await pick(3, {
      age: { min: 20, max: 30 },
      incomeLevels: ['upper_middle', 'high'],
    });

    expect(drawn.templates).toHaveLength(3);
    expect(drawn.audience).toEqual(everyone);
    expect(drawn.widened).toEqual(['age', 'incomeLevels']);
  });

  test('never widens gender, and returns fewer instead', async () => {
    const drawn = await pick(2, { gender: 'male' });

    expect(drawnAges(drawn.templates)).toEqual([25]);
    expect(drawn.audience?.gender).toBe('male');
    expect(drawn.widened).toEqual([]);
  });
});
