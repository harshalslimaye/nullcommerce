import { fileURLToPath } from 'node:url';
import { DrizzleQueryError, getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createDb, type Db } from '../../src';
import * as schema from '../../src/schema';

const url = process.env.TEST_DATABASE_URL ?? '';
if (!url) {
  throw new Error('TEST_DATABASE_URL is not set. Copy .env.example to .env at the repo root.');
}

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));
const tables = Object.values(schema).filter((value) => is(value, PgTable));

// Brings the test database up to the latest migration and returns a client for it.
export async function setupTestDb(): Promise<Db> {
  const db = createDb(url);
  await migrate(db, { migrationsFolder });
  return db;
}

// Empties every table in the schema, so each test starts from a clean database.
export async function resetTestDb(db: Db) {
  const names = tables.map((table) => sql.identifier(getTableName(table)));
  await db.execute(sql`truncate table ${sql.join(names, sql`, `)} cascade`);
}

// Runs a query expected to break a constraint and returns the constraint's name, or undefined if
// the query succeeded. Drizzle wraps driver errors, so the name comes from the Postgres error inside.
export async function violatedConstraint(query: PromiseLike<unknown>) {
  try {
    await query;
  } catch (error) {
    if (error instanceof DrizzleQueryError && error.cause instanceof postgres.PostgresError) {
      return error.cause.constraint_name;
    }
    throw error;
  }
  return undefined;
}
