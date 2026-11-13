import { type Availability, checkAvailability, resolveOrigin, scanFailure } from '@nullcommerce/ai';
import { type Db, schema } from '@nullcommerce/db';
import {
  type CreateScanRequest,
  type Identity,
  readProfile,
  type StoreProfile,
} from '@nullcommerce/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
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
const { personas } = schema;

// What GET /scans and GET /scans/:id return: the scan, a count of its shoppers by state, and a count
// of their visits by state. `loading` shoppers are still being written. All zero until shoppers are
// created, and visits all zero until they are started.
type Counts = {
  scan: typeof schema.scans.$inferSelect;
  total: number;
  ready: number;
  failed: number;
  queued: number;
  running: number;
  finished: number;
  visitsFailed: number;
};

const toScanWithShoppers = ({
  scan,
  total,
  ready,
  failed,
  queued,
  running,
  finished,
  visitsFailed,
}: Counts) => ({
  ...scan,
  // Always the current version, whatever version was saved.
  profile: scan.profile ? readProfile(scan.profile) : null,
  shoppers: { total, ready, failed, loading: total - ready - failed },
  visits: { queued, running, finished, failed: visitsFailed },
});

// A new scan has no shoppers yet.
const withNoShoppers = (scan: typeof schema.scans.$inferSelect) =>
  toScanWithShoppers({
    scan,
    total: 0,
    ready: 0,
    failed: 0,
    queued: 0,
    running: 0,
    finished: 0,
    visitsFailed: 0,
  });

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

  // A scan with how many of its shoppers are in each state, so a list of scans needs one query.
  const withShoppers = () =>
    db
      .select({
        scan: schema.scans,
        total: sql<number>`count(${personas.id})::int`,
        ready: sql<number>`count(${personas.id}) filter (where ${personas.status} = 'ready')::int`,
        failed: sql<number>`count(${personas.id}) filter (where ${personas.status} = 'failed')::int`,
        queued: sql<number>`count(${personas.id}) filter (where ${personas.visitStatus} = 'queued')::int`,
        running: sql<number>`count(${personas.id}) filter (where ${personas.visitStatus} = 'running')::int`,
        finished: sql<number>`count(${personas.id}) filter (where ${personas.visitStatus} = 'finished')::int`,
        visitsFailed: sql<number>`count(${personas.id}) filter (where ${personas.visitStatus} = 'failed')::int`,
      })
      .from(schema.scans)
      .leftJoin(personas, eq(personas.scanId, schema.scans.id))
      .groupBy(schema.scans.id)
      .$dynamic();

  return {
    async create(request: CreateScanRequest) {
      const typedOrigin = new URL(request.url).origin;
      const resolved = await resolve(typedOrigin);

      const [scan] = await db
        .insert(schema.scans)
        .values({ canonicalUrl: resolved.ok ? resolved.origin : typedOrigin })
        .returning();
      if (!scan) throw new Error('Scan insert returned no row');
      if (!resolved.ok) {
        return withNoShoppers(await failNew(scan.id, resolved.errorKind, resolved.errorMessage));
      }

      const availability = await check(scan.canonicalUrl);
      if (!availability.allowed) {
        return withNoShoppers(
          await failNew(scan.id, availability.errorKind, availability.errorMessage),
        );
      }

      // Without the agents (no model key) the store can never be read, so the scan fails now
      // rather than staying loading for good.
      if (!runAgents) {
        return withNoShoppers(
          await failNew(scan.id, 'model_unavailable', 'No model is configured to read the store.'),
        );
      }

      // The agents take seconds, so they run after the response; the scan is returned loading and
      // is ready or failed once they finish.
      background(profileScan(scan.id, scan.canonicalUrl, availability, runAgents));
      return withNoShoppers(scan);
    },

    // Null when no scan has this id.
    async get(id: string) {
      const [scan] = await withShoppers().where(eq(schema.scans.id, id));
      return scan ? toScanWithShoppers(scan) : null;
    },

    // Newest first.
    async list() {
      const rows = await withShoppers().orderBy(
        desc(schema.scans.createdAt),
        desc(schema.scans.id),
      );
      return rows.map(toScanWithShoppers);
    },
  };
}

export type ScanService = ReturnType<typeof createScan>;
