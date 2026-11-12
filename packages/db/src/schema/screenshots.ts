import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { messages } from './messages';

// An image of a page as the shopper saw it, attached to a message as evidence. The image itself is in
// screenshot storage under `filename`. Deleting the row does not delete the file, so whatever deletes
// messages deletes their files too.
export const screenshots = pgTable(
  'screenshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    // Its key in screenshot storage, which names one image only.
    filename: text('filename').notNull(),
    // What it shows, e.g. "Product page, weight and price".
    caption: text('caption'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('screenshots_message_id_idx').on(table.messageId),
    unique('screenshots_filename_key').on(table.filename),
    check('screenshots_filename_check', sql`length(trim(${table.filename})) > 0`),
    check(
      'screenshots_caption_check',
      sql`${table.caption} is null or length(trim(${table.caption})) > 0`,
    ),
  ],
);
