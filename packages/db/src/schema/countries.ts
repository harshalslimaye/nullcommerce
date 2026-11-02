import { paymentMethodsBases } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

// A global table of countries: not tied to a scan or a user. The id is derived from the ISO code
// when loaded, so it stays the same across loads.
export const countries = pgTable(
  'countries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // ISO 3166-1 alpha-2, e.g. `IN`.
    iso: text('iso').notNull(),
    // How the country's payment method list was made: for that country, copied from a generic
    // default, or missing because there is no reliable data.
    paymentMethodsBasis: text('payment_methods_basis', { enum: paymentMethodsBases }).notNull(),
  },
  (table) => [
    unique('countries_iso_key').on(table.iso),
    check('countries_iso_check', sql`${table.iso} ~ '^[A-Z]{2}$'`),
    check('countries_name_check', sql`length(trim(${table.name})) > 0`),
    check(
      'countries_payment_methods_basis_check',
      sql`${table.paymentMethodsBasis} in ('specific', 'generic_fallback', 'none')`,
    ),
  ],
);
