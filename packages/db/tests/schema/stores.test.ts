import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { StoreProfile } from '@nullcommerce/shared';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../src';
import { stores } from '../../src/schema/stores';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const canonicalUrl = 'https://example-watches.in';

const profile: StoreProfile = {
  version: 1,
  market: { country: 'IN', language: 'en-IN', currency: 'INR' },
  categories: [{ name: 'Watches', role: 'core', priceRange: { min: 120000, max: 1800000 } }],
};

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

describe('stores', () => {
  test('starts a new store as loading with no profile or error', async () => {
    const [store] = await db.insert(stores).values({ canonicalUrl }).returning();

    expect(store).toMatchObject({
      canonicalUrl,
      status: 'loading',
      userId: null,
      profile: null,
      profiledAt: null,
      errorKind: null,
      errorMessage: null,
      failedAt: null,
    });
    expect(store?.id).toBeString();
  });

  test('rejects a second store with the same canonical URL', async () => {
    await db.insert(stores).values({ canonicalUrl });

    expect(await violatedConstraint(db.insert(stores).values({ canonicalUrl }))).toBe(
      'stores_canonical_url_unique',
    );
  });

  test('rejects an unknown status', async () => {
    const query = db.execute(
      sql`insert into stores (canonical_url, status) values (${canonicalUrl}, 'archived')`,
    );

    expect(await violatedConstraint(query)).toBe('stores_status_check');
  });

  test('rejects a ready store without a profile', async () => {
    const query = db.insert(stores).values({ canonicalUrl, status: 'ready' });

    expect(await violatedConstraint(query)).toBe('stores_ready_has_profile');
  });

  test('stores and returns the profile of a ready store unchanged', async () => {
    const profiledAt = new Date('2026-10-28T10:00:00Z');
    await db.insert(stores).values({ canonicalUrl, status: 'ready', profile, profiledAt });

    const [store] = await db.select().from(stores).where(eq(stores.canonicalUrl, canonicalUrl));

    expect(store?.profile).toEqual(profile);
    expect(store?.profiledAt).toEqual(profiledAt);
  });

  test('rejects a failed store without an error kind', async () => {
    const query = db
      .insert(stores)
      .values({ canonicalUrl, status: 'failed', failedAt: new Date() });

    expect(await violatedConstraint(query)).toBe('stores_failed_has_error');
  });

  test('rejects a failed store without a failure time', async () => {
    const query = db
      .insert(stores)
      .values({ canonicalUrl, status: 'failed', errorKind: 'unreachable' });

    expect(await violatedConstraint(query)).toBe('stores_failed_has_error');
  });

  test('accepts a failed store with an error kind and failure time', async () => {
    const query = db.insert(stores).values({
      canonicalUrl,
      status: 'failed',
      errorKind: 'unreachable',
      errorMessage: 'Connection timed out',
      failedAt: new Date(),
    });

    expect(await violatedConstraint(query)).toBeUndefined();
  });

  test('checks the status rules when a store is updated', async () => {
    await db.insert(stores).values({ canonicalUrl });

    const query = db
      .update(stores)
      .set({ status: 'ready' })
      .where(eq(stores.canonicalUrl, canonicalUrl));

    expect(await violatedConstraint(query)).toBe('stores_ready_has_profile');
  });
});
