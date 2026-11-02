import { paymentMethodTypes } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { countries } from './countries';

// The candidate ways to pay in each country, one row per method per country. Heuristic, not market
// data; `position` orders a country's list for display only and is never a weight. Type, label and
// `branded` repeat across countries, and the loader writes them all from one place in the seed file.
export const paymentMethods = pgTable(
  'payment_methods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    countryId: uuid('country_id')
      .notNull()
      .references(() => countries.id, { onDelete: 'cascade' }),
    // The same in every country: a brand such as `upi` or a generic code such as `bank_transfer`.
    code: text('code').notNull(),
    type: text('type', { enum: paymentMethodTypes }).notNull(),
    // What a shopper looks for on a page.
    label: text('label').notNull(),
    // Whether `label` is a logo or name a shopper can confirm.
    branded: boolean('branded').notNull(),
    // 1 is the most plausible in that country.
    position: integer('position').notNull(),
    // Where the list came from, so all rows of one list can be removed together.
    source: text('source').notNull(),
  },
  (table) => [
    unique('payment_methods_country_code_key').on(table.countryId, table.code),
    // Also the index for a country's methods in order.
    unique('payment_methods_country_position_key').on(table.countryId, table.position),
    check('payment_methods_code_check', sql`${table.code} ~ '^[a-z0-9]+(_[a-z0-9]+)*$'`),
    check(
      'payment_methods_type_check',
      sql`${table.type} in ('card', 'realtime_bank', 'wallet', 'bank_transfer', 'net_banking', 'cash_on_delivery', 'bnpl', 'cash_voucher', 'invoice', 'bank_debit')`,
    ),
    check('payment_methods_label_check', sql`length(trim(${table.label})) > 0`),
    check('payment_methods_position_check', sql`${table.position} >= 1`),
    check('payment_methods_source_check', sql`length(trim(${table.source})) > 0`),
  ],
);
