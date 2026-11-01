import { type Availability, checkAvailability, resolveOrigin, scanFailure } from '@nullcommerce/ai';
import { type Db, schema } from '@nullcommerce/db';
import type { CreateScanRequest, Identity, StoreProfile } from '@nullcommerce/shared';
import { and, eq } from 'drizzle-orm';
import { buildProfile } from '../lib/build-profile';
import type { RunAgents } from '../lib/run';

export type ScanServiceOptions = {
  // Replaced in tests so no real store is contacted.
  resolve?: typeof resolveOrigin;
  check?: typeof checkAvailability;
  runAgents?: RunAgents;
  // Receives each background run once started. Tests use it to wait for the run to finish.
  background?: (run: Promise<void>) => void;
};

// Background runs save their own failures, so anything reaching here is unexpected (e.g. the
// database is down). Logged so it does not crash the server.
const logBackground = (run: Promise<void>) => {
  run.catch((error) => console.error('Scan background run failed', error));
};

// A store can be scanned any number of times, so each call saves a new scan. Its address is first
// resolved to where the store really lives (e.g. the www address). A store that redirects to
// another domain, blocks us or cannot be reached is saved as failed with the reason. Otherwise the
// agents read the store in the background and the scan ends ready with its profile, or failed.
export function createScan(
  db: Db,
  {
    resolve = resolveOrigin,
    check = checkAvailability,
    runAgents,
    background = logBackground,
  }: ScanServiceOptions = {},
) {
  // Finishes a scan, but only one that is still loading: a late result never overwrites a scan
  // that has already finished. Null when the scan was not loading.
  const finish = async (id: string, values: Partial<typeof schema.scans.$inferInsert>) => {
    const [finished] = await db
      .update(schema.scans)
      .set(values)
      .where(and(eq(schema.scans.id, id), eq(schema.scans.status, 'loading')))
      .returning();
    return finished ?? null;
  };

  const fail = (id: string, errorKind: string, errorMessage: string) =>
    finish(id, { status: 'failed', errorKind, errorMessage, failedAt: new Date() });

  const complete = (id: string, identity: Identity, profile: StoreProfile) =>
    finish(id, {
      status: 'ready',
      name: identity.name,
      description: identity.description,
      profile,
      profiledAt: new Date(),
    });

  // A scan just created is always loading, so failing it must return the row.
  const failNew = async (id: string, errorKind: string, errorMessage: string) => {
    const failed = await fail(id, errorKind, errorMessage);
    if (!failed) throw new Error('Scan update returned no row');
    return failed;
  };

  // Reads the store with the agents and saves what they found, or why they could not.
  const profileScan = async (
    id: string,
    origin: string,
    availability: Extract<Availability, { allowed: true }>,
    run: RunAgents,
  ) => {
    try {
      const results = await run(origin, availability);
      await complete(id, results.identity, buildProfile(results));
    } catch (error) {
      const { errorKind, errorMessage } = scanFailure(error);
      await fail(id, errorKind, errorMessage);
    }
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
      if (!resolved.ok) return failNew(scan.id, resolved.errorKind, resolved.errorMessage);

      const availability = await check(scan.canonicalUrl);
      if (!availability.allowed) {
        return failNew(scan.id, availability.errorKind, availability.errorMessage);
      }

      // The agents take seconds, so they run after the response; the scan is returned loading and
      // is ready or failed once they finish. Without them (no model key) it stays loading.
      if (runAgents) background(profileScan(scan.id, scan.canonicalUrl, availability, runAgents));
      return scan;
    },

    // Null when no scan has this id.
    async get(id: string) {
      const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, id));
      return scan ?? null;
    },

    async list() {
      return db.select().from(schema.scans);
    },
  };
}

export type ScanService = ReturnType<typeof createScan>;
