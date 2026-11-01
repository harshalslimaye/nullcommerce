import { genders, incomeLevels, maritalStatuses } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

// A global library of shopper identities: not tied to a scan or a user, so no foreign keys.
export const templates = pgTable(
  'templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    age: integer('age').notNull(),
    gender: text('gender', { enum: genders }).notNull(),
    // The shopper's current or most recent job; null when there is none.
    occupation: text('occupation'),
    maritalStatus: text('marital_status', { enum: maritalStatuses }).notNull(),
    children: integer('children').notNull().default(0),
    incomeLevel: text('income_level', { enum: incomeLevels }).notNull(),
    // Where the data came from, e.g. "manual" or the name of a dataset.
    source: text('source').notNull(),
  },
  (table) => [
    // Matches the order GET /templates pages in, so a page needs no sort.
    index('templates_age_id_idx').on(table.age, table.id),
    check('templates_age_check', sql`${table.age} >= 18`),
    check('templates_children_check', sql`${table.children} >= 0`),
    check('templates_gender_check', sql`${table.gender} in ('female', 'male')`),
    check(
      'templates_marital_status_check',
      sql`${table.maritalStatus} in ('married', 'separated', 'divorced', 'widowed', 'never_married')`,
    ),
    check(
      'templates_income_level_check',
      sql`${table.incomeLevel} in ('low', 'lower_middle', 'middle', 'upper_middle', 'high')`,
    ),
    check('templates_source_check', sql`length(trim(${table.source})) > 0`),
    check(
      'templates_occupation_check',
      sql`${table.occupation} is null or (length(trim(${table.occupation})) > 0 and ${table.occupation} <> 'none')`,
    ),
  ],
);
