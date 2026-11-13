import { type MessageData, messageRoles, messageTypes } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { personas } from './personas';
import { scans } from './scans';

// One entry in a shopper's story of their visit, in order. Messages are append only: never edited, so a
// v2 chat always sits on top of an unchanged visit. The database cannot check `data`, so every write
// goes through `messageSchema`.
export const messages = pgTable(
  'messages',
  {
    // Time-ordered (Postgres 18's uuidv7), so `order by id` is the order of the story. Each shopper has
    // one writer, whose ids keep increasing even within a millisecond. `created_at` ties within a
    // transaction, so it is for display only.
    id: uuid('id').primaryKey().default(sql`uuidv7()`),
    scanId: uuid('scan_id')
      .notNull()
      .references(() => scans.id, { onDelete: 'cascade' }),
    // The shopper the conversation is with. `role` says who wrote each message.
    personaId: uuid('persona_id').notNull(),
    role: text('role', { enum: messageRoles }).notNull(),
    type: text('type', { enum: messageTypes }).notNull(),
    text: text('text').notNull(),
    // The page it happened on. Issues and decisions must have one: evidence or it didn't happen.
    url: text('url'),
    data: jsonb('data').$type<MessageData>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The persona must belong to the same scan, so a scan's report never counts another scan's
    // shopper. Deleting the persona deletes its messages.
    foreignKey({
      name: 'messages_persona_scan_fkey',
      columns: [table.personaId, table.scanId],
      foreignColumns: [personas.id, personas.scanId],
    }).onDelete('cascade'),
    // A shopper's messages in order, and polling for new ones with `id > after`.
    index('messages_persona_id_id_idx').on(table.personaId, table.id),
    // The report reading a scan's issues and decisions.
    index('messages_scan_id_type_idx').on(table.scanId, table.type),
    check('messages_role_check', sql`${table.role} in ('persona', 'system')`),
    check(
      'messages_type_check',
      sql`${table.type} in ('info', 'action', 'content_issue', 'ux_issue', 'decision', 'error')`,
    ),
    check('messages_text_check', sql`length(trim(${table.text})) > 0`),
    check(
      'messages_data_check',
      sql`${table.data} is null or jsonb_typeof(${table.data}) = 'object'`,
    ),
    // Only our own code reports what it blocked or could not load.
    check('messages_error_from_system', sql`${table.type} <> 'error' or ${table.role} = 'system'`),
    check(
      'messages_evidence_has_url',
      sql`${table.type} not in ('content_issue', 'ux_issue', 'decision') or ${table.url} is not null`,
    ),
  ],
);
