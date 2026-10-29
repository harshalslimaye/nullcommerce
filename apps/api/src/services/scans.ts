import { type Db, schema } from '@nullcommerce/db';
import type { CreateScanRequest } from '@nullcommerce/shared';
import { eq } from 'drizzle-orm';
import type { RunAgents } from '../agents/run';
import { checkAvailability } from '../lib/availability';
import { resolveOrigin } from '../lib/resolve-origin';

export type ScanServiceOptions = {
  // Replaced in tests so no real store is contacted.
  resolve?: typeof resolveOrigin;
  check?: typeof checkAvailability;
  runAgents?: RunAgents;
};

// A store can be scanned any number of times, so each call saves a new scan. Its address is first
// resolved to where the store really lives (e.g. the www address). A store that redirects to
// another domain, blocks us or cannot be reached is saved as failed with the reason.
export function createScan(
  db: Db,
  { resolve = resolveOrigin, check = checkAvailability, runAgents }: ScanServiceOptions = {},
) {
  const fail = async (id: string, errorKind: string, errorMessage: string) => {
    const [failed] = await db
      .update(schema.scans)
      .set({ status: 'failed', errorKind, errorMessage, failedAt: new Date() })
      .where(eq(schema.scans.id, id))
      .returning();
    if (!failed) throw new Error('Scan update returned no row');
    return failed;
  };

  return {
    async create(request: CreateScanRequest) {
      const typedOrigin = new URL(request.url).origin;
      const resolved = await resolve(typedOrigin);

      const [scan] = await db
        .insert(schema.scans)
        .values({ canonicalUrl: resolved.ok ? resolved.origin : typedOrigin })
        .returning();
      if (!scan) throw new Error('Scan insert returned no row');
      if (!resolved.ok) return fail(scan.id, resolved.errorKind, resolved.errorMessage);

      const availability = await check(scan.canonicalUrl);
      if (!availability.allowed) {
        return fail(scan.id, availability.errorKind, availability.errorMessage);
      }

      // For trying the agents only: they run before the response and their answers are returned,
      // not saved. Later they run in the background and fill the scan row.
      if (!runAgents) return scan;
      return { ...scan, agents: await runAgents(scan.canonicalUrl, availability) };
    },

    async list() {
      return db.select().from(schema.scans);
    },
  };
}

export type ScanService = ReturnType<typeof createScan>;
