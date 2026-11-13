import type { SavedStoreProfile, ShopperAudience } from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const scanStatuses = ['loading', 'ready', 'failed'] as const;

export const scans = pgTable(
  'scans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // No foreign key yet: the users table does not exist.
    userId: uuid('user_id'),
    // Not unique: the same store can be scanned more than once.
    canonicalUrl: text('canonical_url').notNull(),
    name: text('name'),
    description: text('description'),
    status: text('status', { enum: scanStatuses }).notNull().default('loading'),
    // May be an older version; read it with `readProfile`.
    profile: jsonb('profile').$type<SavedStoreProfile>(),
    // Who the scan's shoppers were drawn from, saved once when they are created (all filters null for
    // no filter). Null until then, and for scans whose shoppers were created before this column.
    shopperAudience: jsonb('shopper_audience').$type<ShopperAudience>(),
    profiledAt: timestamp('profiled_at', { withTimezone: true }),
    errorKind: text('error_kind'),
    errorMessage: text('error_message'),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    // When the merchant started the scan. Scans saved before this column use their finish time, or the
    // time of the migration if they never finished (migration 0008).
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('scans_user_id_idx').on(table.userId),
    index('scans_canonical_url_idx').on(table.canonicalUrl),
    // The scans list is newest first.
    index('scans_created_at_idx').on(table.createdAt),
    check('scans_status_check', sql`${table.status} in ('loading', 'ready', 'failed')`),
    check(
      'scans_ready_has_profile',
      sql`${table.status} <> 'ready' or ${table.profile} is not null`,
    ),
    check(
      'scans_failed_has_error',
      sql`${table.status} <> 'failed' or (${table.errorKind} is not null and ${table.failedAt} is not null)`,
    ),
  ],
);
