import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import type { Persona } from '@nullcommerce/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { failInterruptedRuns } from '../../src/lib/recover';

const { personas, scans } = schema;
const now = new Date('2026-11-12T10:00:00Z');

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

const addScan = async (values: Partial<typeof scans.$inferInsert> = {}) => {
  const [scan] = await db
    .insert(scans)
    .values({ canonicalUrl: 'https://example-watches.in', ...values })
    .returning();
  if (!scan) throw new Error('Scan insert returned no row');
  return scan;
};

describe('failInterruptedRuns', () => {
  test('fails scans still loading, with the reason', async () => {
    const loading = await addScan();

    expect(await failInterruptedRuns(db, now)).toEqual({ scans: 1, personas: 0, visits: 0 });

    const [saved] = await db.select().from(scans).where(eq(scans.id, loading.id));
    expect(saved).toMatchObject({ status: 'failed', errorKind: 'interrupted', failedAt: now });
    expect(saved?.errorMessage).toContain('restarted');
  });

  test('fails shoppers still loading, so they can be written again', async () => {
    // Finished, so only the shoppers are left to recover. Their scan's state does not matter here.
    const scan = await addScan({
      status: 'failed',
      errorKind: 'unreachable',
      errorMessage: 'Down.',
      failedAt: now,
    });
    await db
      .insert(personas)
      .values([
        { scanId: scan.id },
        { scanId: scan.id, status: 'ready', persona: {} as Persona, description: 'A shopper.' },
      ]);

    expect(await failInterruptedRuns(db, now)).toEqual({ scans: 0, personas: 1, visits: 0 });

    const states = (await db.select().from(personas)).map((persona) => persona.status).sort();
    expect(states).toEqual(['failed', 'ready']);
  });

  test('leaves finished scans alone', async () => {
    const failed = await addScan({
      status: 'failed',
      errorKind: 'unreachable',
      errorMessage: 'Down.',
      failedAt: new Date('2026-11-01T10:00:00Z'),
    });

    expect(await failInterruptedRuns(db, now)).toEqual({ scans: 0, personas: 0, visits: 0 });

    const [saved] = await db.select().from(scans).where(eq(scans.id, failed.id));
    expect(saved).toMatchObject({ errorKind: 'unreachable', failedAt: failed.failedAt });
  });

  test('fails visits left queued or running, so they can be run again', async () => {
    const scan = await addScan({
      status: 'failed',
      errorKind: 'unreachable',
      errorMessage: 'Down.',
      failedAt: now,
    });
    const ready = {
      scanId: scan.id,
      status: 'ready' as const,
      persona: {} as Persona,
      description: 'A shopper.',
    };
    await db.insert(personas).values([
      { ...ready, visitStatus: 'queued' },
      { ...ready, visitStatus: 'running', visitStartedAt: now },
      {
        ...ready,
        visitStatus: 'finished',
        visitOutcome: 'not_buying',
        visitStartedAt: now,
        visitFinishedAt: now,
      },
    ]);

    expect(await failInterruptedRuns(db, now)).toEqual({ scans: 0, personas: 0, visits: 2 });

    const visits = await db.select().from(personas);
    expect(visits.map((row) => row.visitStatus).sort()).toEqual(['failed', 'failed', 'finished']);
    expect(visits.find((row) => row.visitStatus === 'failed')).toMatchObject({
      visitErrorKind: 'interrupted',
      visitFinishedAt: now,
    });
  });
});
