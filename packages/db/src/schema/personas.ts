import { type Persona, personaStatuses, visitOutcomes, visitStatuses } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { scans } from './scans';
import { templates } from './templates';

// One simulated shopper in one scan. A persona starts loading and ends ready or failed, because its
// prose is written after the response. Its facts are one versioned document, so their shape can
// change without a migration. The database cannot check the document's fields, so every write goes
// through `personaSchema`. Values are copied into the document, so reloading `locations` or
// `payment_methods` never changes a saved persona. Its one visit to the store (`visit_*`) has its own
// state beside it, all null until the visit is started.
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
    visitStatus: text('visit_status', { enum: visitStatuses }),
    // Set only when finished. Running out of time is kept apart from deciding not to buy.
    visitOutcome: text('visit_outcome', { enum: visitOutcomes }),
    visitErrorKind: text('visit_error_kind'),
    visitErrorMessage: text('visit_error_message'),
    visitStartedAt: timestamp('visit_started_at', { withTimezone: true }),
    // When it finished or failed.
    visitFinishedAt: timestamp('visit_finished_at', { withTimezone: true }),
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
    // Lets a message name its persona and scan together, so both must match (`messages`).
    unique('personas_id_scan_key').on(table.id, table.scanId),
    check(
      'personas_visit_status_check',
      sql`${table.visitStatus} is null or ${table.visitStatus} in ('queued', 'running', 'finished', 'failed')`,
    ),
    check(
      'personas_visit_outcome_check',
      sql`${table.visitOutcome} is null or (${table.visitStatus} = 'finished' and ${table.visitOutcome} in ('would_buy', 'not_buying', 'ran_out_of_time', 'stopped'))`,
    ),
    // Only a shopper whose description is written can visit the store.
    check(
      'personas_visit_needs_ready',
      sql`${table.visitStatus} is null or ${table.status} = 'ready'`,
    ),
    check(
      'personas_visit_started_has_time',
      sql`${table.visitStatus} not in ('running', 'finished') or ${table.visitStartedAt} is not null`,
    ),
    check(
      'personas_visit_finished_has_outcome',
      sql`${table.visitStatus} <> 'finished' or (${table.visitOutcome} is not null and ${table.visitFinishedAt} is not null)`,
    ),
    check(
      'personas_visit_failed_has_error',
      sql`${table.visitStatus} <> 'failed' or (${table.visitErrorKind} is not null and ${table.visitFinishedAt} is not null)`,
    ),
  ],
);
