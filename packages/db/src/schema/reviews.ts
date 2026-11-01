import { sentiments } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

// A global library of real shoppers' reviews from public datasets: not tied to a scan or a user, so
// no foreign keys. The data is loaded outside the app, so these constraints are the guard on it.
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    text: text('text').notNull(),
    // A coarse product area such as `apparel`; null means the review fits any purchase.
    category: text('category'),
    sentiment: text('sentiment', { enum: sentiments }).notNull(),
    // The dataset the review came from, so all rows of one dataset can be removed together.
    source: text('source').notNull(),
  },
  (table) => [
    // What the service filters by when it lists or picks reviews.
    index('reviews_sentiment_category_idx').on(table.sentiment, table.category),
    check(
      'reviews_text_check',
      sql`length(trim(${table.text})) > 0 and length(${table.text}) <= 2000`,
    ),
    check(
      'reviews_category_check',
      sql`${table.category} is null or ${table.category} ~ '^[a-z]+(_[a-z]+)*$'`,
    ),
    check(
      'reviews_sentiment_check',
      sql`${table.sentiment} in ('negative', 'neutral', 'positive')`,
    ),
    check('reviews_source_check', sql`length(trim(${table.source})) > 0`),
  ],
);
