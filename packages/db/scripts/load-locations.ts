import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createDb } from '../src/client';
import { type LoadReport, loadLocations } from '../src/load-locations';

const usage = 'Usage: pnpm db:load-locations <file> [--dry-run]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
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

let input: unknown;
try {
  input = JSON.parse(await readFile(file, 'utf8'));
} catch {
  fail(`Not valid JSON: ${file}`);
}

function print(report: LoadReport) {
  const lines = [`countries   ${report.countries}`, `cities      ${report.cities}`];

  if (report.dryRun) {
    lines.push(`would load  ${report.locations} locations (dry run, nothing written)`);
  } else {
    lines.push(
      `deleted     ${report.deleted} locations`,
      `inserted    ${report.locations} locations`,
    );
  }

  process.stdout.write(`${lines.join('\n')}\n`);
}

// Connecting is lazy, so a dry run never reaches the database.
const db = createDb(url);
try {
  print(await loadLocations(db, input, { dryRun }));
} catch (error) {
  if (error instanceof Error) fail(error.message);
  throw error;
} finally {
  await db.$client.end();
}
