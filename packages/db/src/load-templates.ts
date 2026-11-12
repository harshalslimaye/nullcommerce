import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { type Template, templateSchema } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { v5 as uuidv5 } from 'uuid';
import type { Db } from './client';
import { templates } from './schema/templates';

export const minAge = 18;
export const maxAge = 80;
// Ages from here up are retired; younger ones with no occupation are unemployed.
export const retirementAge = 60;

const batchSize = 1000;

// Fixed, so the same source and line always give the same template id.
const idNamespace = '6f1d1c3e-8a52-4a52-9d57-5b6a7f2c9e10';

// The id is derived from where a row came from, so loading the same file again updates the rows in
// place and a template keeps its id for anything that later refers to it. It depends on the line
// number, so a file that changes (rows added, removed or reordered) must be loaded under a new
// source: under the same one, rows would take over each other's ids.
export const templateId = (source: string, lineNumber: number) =>
  uuidv5(`${source}:${lineNumber}`, idNamespace);

// The lines of a file, read one at a time. The file is opened only when reading starts: readline
// drops lines that arrive before something is listening, so opening it earlier (for example before
// a database transaction has begun) silently loses the start of the file.
export async function* readLines(file: string) {
  const reader = createInterface({
    input: createReadStream(file),
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  yield* reader;
}

export type ToTemplateResult =
  | { kind: 'blank' }
  | { kind: 'skipped'; reason: 'age_under_18' | 'age_over_80' }
  | { kind: 'rejected'; reason: string }
  | { kind: 'template'; template: Template; id: string; mapped?: 'unemployed' | 'retired' };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Turns one line of the dataset into a template, or says why it is not one. Ages outside the range
// are skipped before anything else is checked, so they never count as invalid. The file's
// employment_status and occupation_code are not kept.
export function toTemplate(line: string, lineNumber: number, source: string): ToTemplateResult {
  if (line.trim() === '') return { kind: 'blank' };

  let row: unknown;
  try {
    row = JSON.parse(line);
  } catch {
    return { kind: 'rejected', reason: 'line: not valid JSON' };
  }
  if (!isObject(row)) return { kind: 'rejected', reason: 'line: not a JSON object' };

  const { age } = row;
  if (typeof age === 'number') {
    if (age < minAge) return { kind: 'skipped', reason: 'age_under_18' };
    if (age > maxAge) return { kind: 'skipped', reason: 'age_over_80' };
  }

  // "none" is not an occupation: say what the person is instead, from their age.
  let mapped: 'unemployed' | 'retired' | undefined;
  let occupation = row.occupation;
  if (typeof occupation === 'string' && occupation.trim().toLowerCase() === 'none') {
    if (typeof age === 'number') {
      mapped = age >= retirementAge ? 'retired' : 'unemployed';
      occupation = mapped;
    }
  }

  const parsed = templateSchema.safeParse({
    age,
    gender: row.gender,
    occupation,
    marital_status: row.marital_status,
    children: row.children,
    income_level: row.income_level,
    source,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join('.') || 'line';
    return { kind: 'rejected', reason: `${field}: ${issue?.message ?? 'invalid'}` };
  }

  return { kind: 'template', template: parsed.data, id: templateId(source, lineNumber), mapped };
}

export type LoadReport = {
  dryRun: boolean;
  read: number;
  skipped: { ageUnder18: number; ageOver80: number };
  // How many rows failed, by "field: message".
  rejected: Record<string, number>;
  mapped: { unemployed: number; retired: number };
  // Rows that passed every rule. In a dry run, how many would be written.
  loaded: number;
  // Only when something was written.
  inserted: number;
  updated: number;
  deleted: number;
};

export type LoadOptions = { source: string; dryRun?: boolean };

type Row = typeof templates.$inferInsert;

const toRow = (template: Template, id: string): Row => ({
  id,
  age: template.age,
  gender: template.gender,
  occupation: template.occupation,
  maritalStatus: template.marital_status,
  children: template.children,
  incomeLevel: template.income_level,
  source: template.source,
});

// Loads templates from the lines of the dataset. Running it again with the same input leaves the
// table as it was; rows of this source that the input no longer produces are removed. All of it
// happens in one transaction, so a failure changes nothing.
export async function loadTemplates(
  db: Db,
  lines: AsyncIterable<string> | Iterable<string>,
  { source, dryRun = false }: LoadOptions,
): Promise<LoadReport> {
  const report: LoadReport = {
    dryRun,
    read: 0,
    skipped: { ageUnder18: 0, ageOver80: 0 },
    rejected: {},
    mapped: { unemployed: 0, retired: 0 },
    loaded: 0,
    inserted: 0,
    updated: 0,
    deleted: 0,
  };

  // Applies the rules to every line and hands the rows to `write` a batch at a time.
  const readRows = async (write: (rows: Row[]) => Promise<void>) => {
    let batch: Row[] = [];
    let lineNumber = 0;

    for await (const line of lines) {
      lineNumber += 1;
      const result = toTemplate(line, lineNumber, source);
      if (result.kind === 'blank') continue;

      report.read += 1;
      if (result.kind === 'skipped') {
        if (result.reason === 'age_under_18') report.skipped.ageUnder18 += 1;
        else report.skipped.ageOver80 += 1;
      } else if (result.kind === 'rejected') {
        report.rejected[result.reason] = (report.rejected[result.reason] ?? 0) + 1;
      } else {
        report.loaded += 1;
        if (result.mapped) report.mapped[result.mapped] += 1;
        batch.push(toRow(result.template, result.id));
        if (batch.length === batchSize) {
          await write(batch);
          batch = [];
        }
      }
    }

    if (batch.length > 0) await write(batch);
  };

  if (dryRun) {
    await readRows(async () => undefined);
  } else {
    await db.transaction(async (tx) => {
      // The ids this run produces, so rows it no longer produces can be found afterwards.
      await tx.execute(sql`create temporary table loaded_ids (id uuid primary key) on commit drop`);

      await readRows(async (rows) => {
        const written = await tx
          .insert(templates)
          .values(rows)
          .onConflictDoUpdate({
            target: templates.id,
            set: {
              age: sql`excluded.age`,
              gender: sql`excluded.gender`,
              occupation: sql`excluded.occupation`,
              maritalStatus: sql`excluded.marital_status`,
              children: sql`excluded.children`,
              incomeLevel: sql`excluded.income_level`,
              source: sql`excluded.source`,
            },
          })
          // xmax is 0 only on a row that was just inserted, not on one that was updated.
          .returning({ inserted: sql<boolean>`(xmax = 0)` });

        for (const { inserted } of written) {
          if (inserted) report.inserted += 1;
          else report.updated += 1;
        }

        const ids = sql.join(
          rows.map((row) => sql`(${row.id})`),
          sql`, `,
        );
        await tx.execute(sql`insert into loaded_ids (id) values ${ids}`);
      });

      const removed = await tx.execute<{ count: number }>(sql`
        with removed as (
          delete from templates
          where source = ${source}
            and not exists (select 1 from loaded_ids where loaded_ids.id = templates.id)
          returning 1
        )
        select count(*)::int as count from removed
      `);
      report.deleted = removed[0]?.count ?? 0;
    });
  }

  const rejected = Object.values(report.rejected).reduce((sum, count) => sum + count, 0);
  const skipped = report.skipped.ageUnder18 + report.skipped.ageOver80;
  if (report.read !== skipped + rejected + report.loaded) {
    throw new Error('Loader counts do not add up');
  }

  return report;
}
