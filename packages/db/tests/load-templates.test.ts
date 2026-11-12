import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../src';
import { loadTemplates, readLines, templateId, toTemplate } from '../src/load-templates';
import { templates } from '../src/schema/templates';
import { resetTestDb, setupTestDb } from './helpers/test-db';

const source = 'test-source';

// A made-up row in the shape of the dataset.
const row = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    age: 52,
    gender: 'male',
    occupation: 'Graphic designers',
    employment_status: 'employed',
    marital_status: 'married',
    children: 1,
    income_level: 'middle',
    occupation_code: 'occp_2634',
    ...overrides,
  });

const template = (line: string, lineNumber = 1) => {
  const result = toTemplate(line, lineNumber, source);
  if (result.kind !== 'template') throw new Error(`Expected a template, got ${result.kind}`);
  return result;
};

// Why a row was rejected, or undefined if it was not.
const rejection = (line: string) => {
  const result = toTemplate(line, 1, source);
  return result.kind === 'rejected' ? result.reason : undefined;
};

describe('toTemplate', () => {
  test('maps a valid row, with the source and without the fields templates do not keep', () => {
    const { template: result } = template(row());

    expect(result).toEqual({
      age: 52,
      gender: 'male',
      occupation: 'Graphic designers',
      marital_status: 'married',
      children: 1,
      income_level: 'middle',
      source,
    });
  });

  test('skips ages under 18 and over 80, and keeps 18 and 80', () => {
    expect(toTemplate(row({ age: 17 }), 1, source)).toEqual({
      kind: 'skipped',
      reason: 'age_under_18',
    });
    expect(toTemplate(row({ age: 81 }), 1, source)).toEqual({
      kind: 'skipped',
      reason: 'age_over_80',
    });
    expect(toTemplate(row({ age: 18 }), 1, source).kind).toBe('template');
    expect(toTemplate(row({ age: 80 }), 1, source).kind).toBe('template');
  });

  test('skips an out-of-range age even when the row is also invalid', () => {
    expect(toTemplate(row({ age: 95, gender: 'robot' }), 1, source)).toEqual({
      kind: 'skipped',
      reason: 'age_over_80',
    });
  });

  test('turns the occupation none into unemployed under 60', () => {
    const result = template(row({ age: 59, occupation: 'none' }));

    expect(result.template.occupation).toBe('unemployed');
    expect(result.mapped).toBe('unemployed');
  });

  test('turns the occupation none into retired at 60 and over', () => {
    for (const age of [60, 61, 80]) {
      const result = template(row({ age, occupation: 'none' }));

      expect(result.template.occupation).toBe('retired');
      expect(result.mapped).toBe('retired');
    }
  });

  test('decides from age alone, not from the file employment status', () => {
    const result = template(row({ age: 70, occupation: 'none', employment_status: 'student' }));

    expect(result.template.occupation).toBe('retired');
  });

  test('treats none with spaces or capitals as none', () => {
    expect(template(row({ age: 30, occupation: '  None ' })).template.occupation).toBe(
      'unemployed',
    );
    expect(template(row({ age: 30, occupation: 'NONE' })).template.occupation).toBe('unemployed');
  });

  test('keeps other occupations as they are', () => {
    for (const occupation of [
      'software_engineer',
      'qa_engineer',
      'Unemployed, with no work experience in the last 5 years or earlier or never worked',
    ]) {
      const result = template(row({ occupation }));

      expect(result.template.occupation).toBe(occupation);
      expect(result.mapped).toBeUndefined();
    }
  });

  test('rejects an unknown enum value with its field', () => {
    expect(rejection(row({ gender: 'robot' }))).toMatch(/^gender:/);
    expect(rejection(row({ marital_status: 'single' }))).toMatch(/^marital_status:/);
    expect(rejection(row({ income_level: 'rich' }))).toMatch(/^income_level:/);
  });

  test('rejects a row with no age', () => {
    expect(rejection(row({ age: undefined }))).toMatch(/^age:/);
  });

  test('rejects a line that is not JSON or not an object', () => {
    expect(toTemplate('{not json', 1, source)).toEqual({
      kind: 'rejected',
      reason: 'line: not valid JSON',
    });
    expect(toTemplate('[1, 2]', 1, source)).toEqual({
      kind: 'rejected',
      reason: 'line: not a JSON object',
    });
    expect(toTemplate('42', 1, source)).toEqual({
      kind: 'rejected',
      reason: 'line: not a JSON object',
    });
  });

  test('ignores a blank line', () => {
    expect(toTemplate('', 1, source)).toEqual({ kind: 'blank' });
    expect(toTemplate('   ', 1, source)).toEqual({ kind: 'blank' });
  });

  test('gives the same id for the same source and line, and another for another', () => {
    expect(templateId(source, 5)).toBe(templateId(source, 5));
    expect(templateId(source, 5)).not.toBe(templateId(source, 6));
    expect(templateId(source, 5)).not.toBe(templateId('other', 5));
    expect(template(row(), 5).id).toBe(templateId(source, 5));
  });

  // Ids already saved in the development database. Reloading relies on the same input giving the
  // same id, so these must never change, whichever UUID library makes them.
  test.each([
    ['personas-titled', 1, '748c2ec0-fb4d-53b5-afe9-59fe5ed0dda9'],
    ['personas-titled', 2, 'c6d7b90e-e18e-5357-8c8d-75d1b95cd79e'],
  ])('gives the saved id for %s line %d', (savedSource, lineNumber, id) => {
    expect(templateId(savedSource, lineNumber)).toBe(id);
  });
});

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

const all = () => db.select().from(templates).orderBy(asc(templates.id));

describe('loadTemplates', () => {
  const lines = [
    row({ age: 52 }),
    row({ age: 17 }), // skipped
    row({ age: 43, occupation: 'none' }), // unemployed
    row({ age: 90 }), // skipped
    row({ age: 67, occupation: 'none' }), // retired
    row({ gender: 'robot' }), // rejected
    '',
    row({ age: 30, gender: 'female' }),
  ];

  test('loads the valid rows and counts every line', async () => {
    const report = await loadTemplates(db, lines, { source });

    expect(report).toMatchObject({
      read: 7,
      skipped: { ageUnder18: 1, ageOver80: 1 },
      mapped: { unemployed: 1, retired: 1 },
      loaded: 4,
      inserted: 4,
      updated: 0,
      deleted: 0,
    });
    expect(Object.values(report.rejected)).toEqual([1]);
    expect(await all()).toHaveLength(4);
  });

  test('stores unemployed and retired, never none, and nothing outside 18 to 80', async () => {
    await loadTemplates(db, lines, { source });
    const rows = await all();

    expect(rows.map((r) => r.occupation)).not.toContain('none');
    expect(rows.map((r) => r.occupation)).toEqual(
      expect.arrayContaining(['unemployed', 'retired']),
    );
    expect(rows.every((r) => r.age >= 18 && r.age <= 80)).toBe(true);
    expect(rows.every((r) => r.source === source)).toBe(true);
  });

  test('running it twice gives the same table, with the same ids', async () => {
    await loadTemplates(db, lines, { source });
    const first = await all();

    const second = await loadTemplates(db, lines, { source });

    expect(second).toMatchObject({ loaded: 4, inserted: 0, updated: 4, deleted: 0 });
    expect(await all()).toEqual(first);
  });

  test('updates a changed row in place and keeps its id', async () => {
    await loadTemplates(db, [row({ age: 40, income_level: 'low' })], { source });
    const [before] = await all();

    await loadTemplates(db, [row({ age: 41, income_level: 'high' })], { source });
    const rows = await all();

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: before?.id, age: 41, incomeLevel: 'high' });
  });

  test('deletes a row of this source that the input no longer produces', async () => {
    await loadTemplates(db, [row({ age: 40 }), row({ age: 50 })], { source });

    const report = await loadTemplates(db, [row({ age: 40 }), row({ age: 95 })], { source });

    expect(report).toMatchObject({ loaded: 1, updated: 1, deleted: 1 });
    expect((await all()).map((r) => r.age)).toEqual([40]);
  });

  test('leaves the rows of another source alone', async () => {
    await loadTemplates(db, [row({ age: 40 })], { source: 'other' });

    await loadTemplates(db, [row({ age: 50 })], { source });

    const rows = await db.select().from(templates).where(eq(templates.source, 'other'));
    expect(rows).toHaveLength(1);
    expect(await all()).toHaveLength(2);
  });

  test('a dry run reports the counts and writes nothing', async () => {
    const report = await loadTemplates(db, lines, { source, dryRun: true });

    expect(report).toMatchObject({ dryRun: true, read: 7, loaded: 4 });
    expect(await all()).toHaveLength(0);
  });

  test('a dry run does not delete', async () => {
    await loadTemplates(db, [row({ age: 40 })], { source });

    await loadTemplates(db, [row({ age: 50 })], { source, dryRun: true });

    expect(await all()).toHaveLength(1);
  });

  test('a failure part-way changes nothing, including the delete', async () => {
    await loadTemplates(db, [row({ age: 40 })], { source });
    const before = await all();

    async function* failing() {
      yield row({ age: 50 });
      throw new Error('Stream broke');
    }

    await expect(loadTemplates(db, failing(), { source })).rejects.toThrow('Stream broke');
    expect(await all()).toEqual(before);
  });

  test('loads input larger than one batch', async () => {
    const many = Array.from({ length: 2500 }, (_, i) => row({ age: 18 + (i % 60) }));

    const report = await loadTemplates(db, many, { source });
    const ids = await db
      .select({ id: templates.id })
      .from(templates)
      .where(and(eq(templates.source, source)));

    expect(report).toMatchObject({ read: 2500, loaded: 2500, inserted: 2500 });
    expect(ids).toHaveLength(2500);
  });

  test('loads every line of a file, with line numbers that match the file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'load-templates-'));
    try {
      const file = join(dir, 'rows.jsonl');
      const count = 5000;
      writeFileSync(
        file,
        `${Array.from({ length: count }, (_, i) => row({ age: 18 + (i % 60) })).join('\n')}\n`,
      );

      const report = await loadTemplates(db, readLines(file), { source });
      const [first] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, templateId(source, 1)));
      const [last] = await db
        .select()
        .from(templates)
        .where(eq(templates.id, templateId(source, count)));

      expect(report).toMatchObject({ read: count, loaded: count, inserted: count });
      expect(first?.age).toBe(18);
      expect(last?.age).toBe(18 + ((count - 1) % 60));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
