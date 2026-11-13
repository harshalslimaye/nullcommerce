import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb } from '../src/client';
import { type LoadReport, loadTemplates, readLines } from '../src/load-templates';

const usage = 'Usage: pnpm db:load-templates <file> [--source <name>] [--dry-run]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    source: { type: 'string', default: 'personas-titled' },
    'dry-run': { type: 'boolean', default: false },
  },
});

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const [file] = positionals;
if (!file || positionals.length > 1) {
  fail(usage);
}
if (
  !(await stat(file).then(
    (info) => info.isFile(),
    () => false,
  ))
) {
  fail(`File not found: ${file}`);
}

const dryRun = values['dry-run'];
const url = process.env.DATABASE_URL ?? '';
if (!dryRun && !url) {
  fail('DATABASE_URL is not set. Copy .env.example to .env at the repo root.');
}

// Counts only: the dataset is large and must never be printed.
function print(report: LoadReport) {
  const rejected = Object.entries(report.rejected).sort((a, b) => b[1] - a[1]);
  const rejectedTotal = rejected.reduce((sum, [, count]) => sum + count, 0);
  const skipped = report.skipped.ageUnder18 + report.skipped.ageOver80;

  const lines = [
    `read        ${report.read}`,
    `skipped     ${skipped} (age under 18: ${report.skipped.ageUnder18}, age over 80: ${report.skipped.ageOver80})`,
    `rejected    ${rejectedTotal}`,
    ...rejected.map(([reason, count]) => `            ${reason}: ${count}`),
    `mapped      none -> unemployed: ${report.mapped.unemployed}, none -> retired: ${report.mapped.retired}`,
  ];

  if (report.dryRun) {
    lines.push(`would load  ${report.loaded} (dry run, nothing written)`);
  } else {
    lines.push(
      `loaded      ${report.loaded} (inserted: ${report.inserted}, updated: ${report.updated})`,
      `deleted     ${report.deleted} (stale rows)`,
    );
  }

  process.stdout.write(`${lines.join('\n')}\n`);
}

// Connecting is lazy, so a dry run never reaches the database.
const db = createDb(url);
try {
  print(await loadTemplates(db, readLines(file), { source: values.source, dryRun }));
} finally {
  await db.$client.end();
}
