import type { SavedStoreProfile } from '@nullcommerce/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { scans } from '../../src/schema/scans';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const canonicalUrl = 'https://example-watches.in';

// A version 1 profile, as older scans saved it: the column keeps any saved version.
const profile: SavedStoreProfile = {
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

describe('scans', () => {
  test('starts a new scan as loading with no profile or error', async () => {
    const [scan] = await db.insert(scans).values({ canonicalUrl }).returning();

    expect(scan).toMatchObject({
      canonicalUrl,
      status: 'loading',
      userId: null,
      profile: null,
      profiledAt: null,
      errorKind: null,
      errorMessage: null,
      failedAt: null,
    });
    expect(scan?.id).toBeTypeOf('string');
    expect(scan?.createdAt).toBeInstanceOf(Date);
  });

  test('allows multiple scans with the same canonical URL', async () => {
    await db.insert(scans).values({ canonicalUrl });
    await db.insert(scans).values({ canonicalUrl });

    const rows = await db.select().from(scans).where(eq(scans.canonicalUrl, canonicalUrl));
    expect(rows).toHaveLength(2);
  });

  test('rejects an unknown status', async () => {
    const query = db.execute(
      sql`insert into scans (canonical_url, status) values (${canonicalUrl}, 'archived')`,
    );

    expect(await violatedConstraint(query)).toBe('scans_status_check');
  });

  test('rejects a ready scan without a profile', async () => {
    const query = db.insert(scans).values({ canonicalUrl, status: 'ready' });

    expect(await violatedConstraint(query)).toBe('scans_ready_has_profile');
  });

  test('scans and returns the profile of a ready scan unchanged', async () => {
    const profiledAt = new Date('2026-10-28T10:00:00Z');
    await db.insert(scans).values({ canonicalUrl, status: 'ready', profile, profiledAt });

    const [scan] = await db.select().from(scans).where(eq(scans.canonicalUrl, canonicalUrl));

    expect(scan?.profile).toEqual(profile);
    expect(scan?.profiledAt).toEqual(profiledAt);
  });

  test('rejects a failed scan without an error kind', async () => {
    const query = db.insert(scans).values({ canonicalUrl, status: 'failed', failedAt: new Date() });

    expect(await violatedConstraint(query)).toBe('scans_failed_has_error');
  });

  test('rejects a failed scan without a failure time', async () => {
    const query = db
      .insert(scans)
      .values({ canonicalUrl, status: 'failed', errorKind: 'unreachable' });

    expect(await violatedConstraint(query)).toBe('scans_failed_has_error');
  });

  test('accepts a failed scan with an error kind and failure time', async () => {
    const query = db.insert(scans).values({
      canonicalUrl,
      status: 'failed',
      errorKind: 'unreachable',
      errorMessage: 'Connection timed out',
      failedAt: new Date(),
    });

    expect(await violatedConstraint(query)).toBeUndefined();
  });

  test('checks the status rules when a scan is updated', async () => {
    await db.insert(scans).values({ canonicalUrl });

    const query = db
      .update(scans)
      .set({ status: 'ready' })
      .where(eq(scans.canonicalUrl, canonicalUrl));

    expect(await violatedConstraint(query)).toBe('scans_ready_has_profile');
  });
});
