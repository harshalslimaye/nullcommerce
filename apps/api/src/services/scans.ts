import { type Db, schema } from '@nullcommerce/db';
import type { CreateScanRequest } from '@nullcommerce/shared';
import { eq } from 'drizzle-orm';
import type { RunAgents } from '../agents/run';
import { checkAvailability } from '../lib/availability';

// A store can be scanned any number of times, so each call saves a new scan. A store that blocks
// us or cannot be reached is saved as failed with the reason.
export function createScan(
  db: Db,
  check: typeof checkAvailability = checkAvailability,
  runAgents?: RunAgents,
) {
  return {
    async create(request: CreateScanRequest) {
      const [scan] = await db
        .insert(schema.scans)
        .values({ canonicalUrl: new URL(request.url).origin })
        .returning();
      if (!scan) throw new Error('Scan insert returned no row');

      const availability = await check(scan.canonicalUrl);
      if (availability.allowed) {
        // For trying the agents only: they run before the response and their answers are
        // returned, not saved. Later they run in the background and fill the scan row.
        if (!runAgents) return scan;
        return { ...scan, agents: await runAgents(scan.canonicalUrl, availability) };
      }

      const [failed] = await db
        .update(schema.scans)
        .set({
          status: 'failed',
          errorKind: availability.errorKind,
          errorMessage: availability.errorMessage,
          failedAt: new Date(),
        })
        .where(eq(schema.scans.id, scan.id))
        .returning();
      if (!failed) throw new Error('Scan update returned no row');
      return failed;
    },

    async list() {
      return db.select().from(schema.scans);
    },
  };
}

export type ScanService = ReturnType<typeof createScan>;
