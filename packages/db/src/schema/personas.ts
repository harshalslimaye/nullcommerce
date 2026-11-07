import { type Persona, personaStatuses } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { scans } from './scans';
import { templates } from './templates';

// One simulated shopper in one scan. A persona starts loading and ends ready or failed, because its
// prose is written after the response. Its facts are one versioned document, so their shape can
// change without a migration. The database cannot check the document's fields, so every write goes
// through `personaSchema`. Values are copied into the document, so reloading `locations` or
// `payment_methods` never changes a saved persona.
export const personas = pgTable(
  'personas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scanId: uuid('scan_id')
      .notNull()
      .references(() => scans.id, { onDelete: 'cascade' }),
    // Where the identity came from. The document keeps its own copy, so the persona outlives it.
    templateId: uuid('template_id').references(() => templates.id, { onDelete: 'set null' }),
    status: text('status', { enum: personaStatuses }).notNull().default('loading'),
    persona: jsonb('persona').$type<Persona>(),
    // Who the shopper is, as Markdown. Code adds its headings.
    description: text('description'),
    errorKind: text('error_kind'),
    errorMessage: text('error_message'),
    failedAt: timestamp('failed_at', { withTimezone: true }),
  },
  (table) => [
    // A scan never uses an identity twice. Null template ids do not count as the same. Also the index
    // for a scan's shoppers.
    unique('personas_scan_template_key').on(table.scanId, table.templateId),
    check('personas_status_check', sql`${table.status} in ('loading', 'ready', 'failed')`),
    check(
      'personas_persona_check',
      sql`${table.persona} is null or jsonb_typeof(${table.persona}) = 'object'`,
    ),
    check(
      'personas_description_check',
      sql`${table.description} is null or length(trim(${table.description})) > 0`,
    ),
    check(
      'personas_ready_has_persona',
      sql`${table.status} <> 'ready' or (${table.persona} is not null and ${table.description} is not null)`,
    ),
    check(
      'personas_failed_has_error',
      sql`${table.status} <> 'failed' or (${table.errorKind} is not null and ${table.failedAt} is not null)`,
    ),
  ],
);
