import { sql } from 'drizzle-orm';
import { check, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { countries } from './countries';

// Real places that a persona's location is drawn from, one row per postal code.
// A persona copies these values, so reloading this table never changes a saved persona. City and
// region repeat on each of a city's rows, and the loader writes them from one place in the seed file.
export const locations = pgTable(
  'locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    countryId: uuid('country_id')
      .notNull()
      .references(() => countries.id, { onDelete: 'cascade' }),
    // The source's sub-district. Names repeat across regions, so a city is its name and region
    // together.
    city: text('city').notNull(),
    // The state or province. Null where the country has none.
    region: text('region'),
    // Text, so the code is stored exactly as written. The format differs by country, so the seed
    // file's schema checks it.
    postalCode: text('postal_code').notNull(),
    // Where the rows came from, so all rows of one source can be removed together.
    source: text('source').notNull(),
  },
  (table) => [
    // Also the index for a country's locations.
    unique('locations_country_postal_code_key').on(table.countryId, table.postalCode),
    check('locations_city_check', sql`length(trim(${table.city})) > 0`),
    check(
      'locations_region_check',
      sql`${table.region} is null or length(trim(${table.region})) > 0`,
    ),
    check('locations_postal_code_check', sql`length(trim(${table.postalCode})) > 0`),
    check('locations_source_check', sql`length(trim(${table.source})) > 0`),
  ],
);
