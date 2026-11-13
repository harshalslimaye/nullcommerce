import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { templates } from '../../src/schema/templates';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const template = {
  age: 52,
  gender: 'male',
  occupation: 'Graphic designers',
  maritalStatus: 'married',
  children: 1,
  incomeLevel: 'middle',
  source: 'manual',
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
    age: 52,
    gender: 'male',
    occupation: 'Graphic designers',
    marital_status: 'married',
    children: 1,
    income_level: 'middle',
    source: 'manual',
    ...overrides,
  };

  return db.execute(sql`
    insert into templates (age, gender, occupation, marital_status, children, income_level, source)
    values (${row.age}, ${row.gender}, ${row.occupation}, ${row.marital_status}, ${row.children},
      ${row.income_level}, ${row.source})
  `);
}

describe('templates', () => {
  test('saves and returns a template unchanged', async () => {
    const [saved] = await db.insert(templates).values(template).returning();

    expect(saved).toMatchObject(template);
    expect(saved?.id).toBeTypeOf('string');
  });

  test('defaults children to 0', async () => {
    const { children: _, ...withoutChildren } = template;
    const [saved] = await db.insert(templates).values(withoutChildren).returning();

    expect(saved?.children).toBe(0);
  });

  test('allows a null occupation', async () => {
    const [saved] = await db
      .insert(templates)
      .values({ ...template, occupation: null })
      .returning();

    expect(saved?.occupation).toBeNull();
  });

  test('rejects an age under 18', async () => {
    expect(await violatedConstraint(insertRaw({ age: 17 }))).toBe('templates_age_check');
  });

  test('rejects negative children', async () => {
    expect(await violatedConstraint(insertRaw({ children: -1 }))).toBe('templates_children_check');
  });

  test('rejects an unknown gender', async () => {
    expect(await violatedConstraint(insertRaw({ gender: 'robot' }))).toBe('templates_gender_check');
  });

  test('rejects an unknown marital status', async () => {
    expect(await violatedConstraint(insertRaw({ marital_status: 'single' }))).toBe(
      'templates_marital_status_check',
    );
  });

  test('rejects an unknown income level', async () => {
    expect(await violatedConstraint(insertRaw({ income_level: 'rich' }))).toBe(
      'templates_income_level_check',
    );
  });

  test('rejects a blank source', async () => {
    expect(await violatedConstraint(insertRaw({ source: '   ' }))).toBe('templates_source_check');
  });

  test('rejects a blank occupation', async () => {
    expect(await violatedConstraint(insertRaw({ occupation: '   ' }))).toBe(
      'templates_occupation_check',
    );
  });

  test('rejects the occupation none', async () => {
    expect(await violatedConstraint(insertRaw({ occupation: 'none' }))).toBe(
      'templates_occupation_check',
    );
  });

  test('has an index matching the order templates are listed in', async () => {
    const rows = await db.execute<{ indexdef: string }>(
      sql`select indexdef from pg_indexes where tablename = 'templates' and indexname = 'templates_age_id_idx'`,
    );

    expect(rows[0]?.indexdef).toContain('(age, id)');
  });
});
