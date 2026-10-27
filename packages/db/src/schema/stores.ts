import type { StoreProfile } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const storeStatuses = ['loading', 'ready', 'failed'] as const;

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // No foreign key yet: the users table does not exist.
    userId: uuid('user_id'),
    canonicalUrl: text('canonical_url').notNull().unique(),
    name: text('name'),
    description: text('description'),
    status: text('status', { enum: storeStatuses }).notNull().default('loading'),
    profile: jsonb('profile').$type<StoreProfile>(),
    profiledAt: timestamp('profiled_at', { withTimezone: true }),
    errorKind: text('error_kind'),
    errorMessage: text('error_message'),
    failedAt: timestamp('failed_at', { withTimezone: true }),
  },
  (table) => [
    index('stores_user_id_idx').on(table.userId),
    check('stores_status_check', sql`${table.status} in ('loading', 'ready', 'failed')`),
    check(
      'stores_ready_has_profile',
      sql`${table.status} <> 'ready' or ${table.profile} is not null`,
    ),
    check(
      'stores_failed_has_error',
      sql`${table.status} <> 'failed' or (${table.errorKind} is not null and ${table.failedAt} is not null)`,
    ),
  ],
);
