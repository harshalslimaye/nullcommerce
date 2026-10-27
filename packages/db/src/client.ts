import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

// Takes the URL explicitly so tests can point at the test database.
export function createDb(url: string) {
  return drizzle({ client: postgres(url), schema });
}

export type Db = ReturnType<typeof createDb>;
