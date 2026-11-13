// Starts a scan's shopper visits and keeps their state on each persona. Starting saves every shopper
// to visit as queued, then the visits run in the background, a few at a time across all scans. Each
// visit's messages are saved as it goes, so a visit that fails keeps what it wrote until it is run
// again. A visit left queued or running by a restart is failed at startup (see lib/recover.ts).
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ScanError } from '@nullcommerce/ai';
import { type Db, schema } from '@nullcommerce/db';
import { readPersona } from '@nullcommerce/shared';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { createLimiter } from '../lib/limiter';
import { type RunVisit, type SaveEntries, VisitError } from '../lib/visit-runner';

const { messages, personas, scans, screenshots } = schema;

export type VisitServiceOptions = {
  // Missing when no model key is set, in which case no visit starts.
  runVisit?: RunVisit;
  // Where screenshot files are written. Visits need it: screenshots are their evidence.
  screenshotsDir?: string;
  // No store's ownership can be verified yet, so production starts no visit at all.
  requireVerifiedStore?: boolean;
  // Visits running at once, across every scan.
  maxConcurrentVisits?: number;
  // How long one visit may take before it is stopped and failed.
  maxVisitMinutes?: number;
  // Receives each background run once started. Tests use it to wait for the run to finish.
  background?: (run: Promise<void>) => void;
};

export type StartVisitsError =
  | 'not_found'
  | 'scan_not_ready'
  | 'no_shoppers'
  | 'store_not_verified'
  | 'model_unavailable'
  | 'screenshots_unavailable';

// Background runs save each visit's failure, so anything reaching here is unexpected (e.g. the
// database is down). Logged so it does not crash the server.
const logBackground = (run: Promise<void>) => {
  run.catch((error) => console.error('Visit background run failed', error));
};

const ignore = () => undefined;

// Why a visit failed, as saved on the persona. Raw errors are never saved: they can hold model output
// or request details.
function visitFailure(error: unknown, signal: AbortSignal) {
  if (error instanceof VisitError) return { kind: error.kind, message: error.message };
  if (error instanceof ScanError) return { kind: error.errorKind, message: error.message };
  if (signal.aborted) {
    return { kind: 'timed_out', message: 'The visit took longer than we allow and was stopped.' };
  }
  return { kind: 'visit_failed', message: 'The shopper could not finish the visit.' };
}

export function createVisits(
  db: Db,
  {
    runVisit,
    screenshotsDir,
    requireVerifiedStore = false,
    maxConcurrentVisits = 2,
    maxVisitMinutes = 20,
    background = logBackground,
  }: VisitServiceOptions = {},
) {
  const limit = createLimiter(maxConcurrentVisits);
  const dir = screenshotsDir ? resolve(screenshotsDir) : undefined;

  // Saves one step's messages in order, each with its screenshots written to files first.
  const saverFor =
    (scanId: string, personaId: string, folder: string): SaveEntries =>
    (entries) =>
      db.transaction(async (tx) => {
        for (const { message, screenshots: shots } of entries) {
          const [row] = await tx
            .insert(messages)
            .values({ scanId, personaId, ...message })
            .returning({ id: messages.id });
          for (const shot of shots) {
            const filename = `${randomUUID()}.jpg`;
            await writeFile(join(folder, filename), shot.image);
            await tx
              .insert(screenshots)
              .values({ messageId: row?.id ?? '', filename, caption: shot.caption });
          }
        }
      });

  // Runs one queued visit and saves how it ended. Only a visit still in the state this run expects
  // is updated, so a late result never overwrites a newer one.
  const visitOne = async (scanId: string, origin: string, row: typeof personas.$inferSelect) => {
    const signal = AbortSignal.timeout(maxVisitMinutes * 60_000);
    const started = await db
      .update(personas)
      .set({ visitStatus: 'running', visitStartedAt: new Date() })
      .where(and(eq(personas.id, row.id), eq(personas.visitStatus, 'queued')))
      .returning({ id: personas.id });
    if (started.length === 0) return;

    const running = and(eq(personas.id, row.id), eq(personas.visitStatus, 'running'));
    try {
      const persona = readPersona(row.persona);
      const result = await (runVisit as RunVisit)(
        {
          origin,
          description: row.description ?? '',
          device: persona.digital_behavior.device_type,
          country: persona.identity.country,
          postalCode: persona.identity.zip,
          limits: {
            maxPages: persona.digital_behavior.browsing.max_pages,
            maxProductsOpened: persona.digital_behavior.browsing.max_products_opened,
          },
        },
        saverFor(scanId, row.id, dir as string),
        signal,
      );
      await db
        .update(personas)
        .set({ visitStatus: 'finished', visitOutcome: result.outcome, visitFinishedAt: new Date() })
        .where(running);
    } catch (error) {
      const { kind, message } = visitFailure(error, signal);
      await db
        .update(personas)
        .set({
          visitStatus: 'failed',
          visitErrorKind: kind,
          visitErrorMessage: message,
          visitFinishedAt: new Date(),
        })
        .where(running);
    }
  };

  return {
    // Queues a visit for every ready shopper of the scan that has not visited, and starts them, or says
    // why it cannot. A shopper gets one visit: a later request runs only failed visits again (after
    // deleting what they wrote) and shoppers that became ready since, and does nothing otherwise.
    async start(scanId: string) {
      const fail = (error: StartVisitsError) => ({ ok: false as const, error });

      const started = await db.transaction(async (tx) => {
        const [scan] = await tx.select().from(scans).where(eq(scans.id, scanId)).for('update');
        if (!scan) return fail('not_found');
        if (scan.status !== 'ready') return fail('scan_not_ready');
        if (requireVerifiedStore) return fail('store_not_verified');
        if (!runVisit) return fail('model_unavailable');
        if (!dir) return fail('screenshots_unavailable');

        const ready = await tx
          .select({ id: personas.id })
          .from(personas)
          .where(and(eq(personas.scanId, scanId), eq(personas.status, 'ready')));
        if (ready.length === 0) return fail('no_shoppers');

        const due = and(
          eq(personas.scanId, scanId),
          eq(personas.status, 'ready'),
          or(isNull(personas.visitStatus), eq(personas.visitStatus, 'failed')),
        );
        const failedIds = (
          await tx
            .select({ id: personas.id })
            .from(personas)
            .where(and(due, eq(personas.visitStatus, 'failed')))
        ).map(({ id }) => id);

        // A failed visit is not a story: what it wrote is deleted before it runs again.
        const oldFiles = failedIds.length
          ? (
              await tx
                .select({ filename: screenshots.filename })
                .from(screenshots)
                .innerJoin(messages, eq(screenshots.messageId, messages.id))
                .where(inArray(messages.personaId, failedIds))
            ).map(({ filename }) => filename)
          : [];
        if (failedIds.length)
          await tx.delete(messages).where(inArray(messages.personaId, failedIds));

        const queued = await tx
          .update(personas)
          .set({
            visitStatus: 'queued',
            visitOutcome: null,
            visitErrorKind: null,
            visitErrorMessage: null,
            visitStartedAt: null,
            visitFinishedAt: null,
          })
          .where(due)
          .returning();

        return { ok: true as const, origin: scan.canonicalUrl, queued, oldFiles };
      });

      if (!started.ok) return started;

      // After the commit, so a run never sees rows that were rolled back.
      const folder = dir as string;
      await Promise.all(started.oldFiles.map((name) => unlink(join(folder, name)).catch(ignore)));
      if (started.queued.length) {
        await mkdir(folder, { recursive: true });
        background(
          Promise.all(
            started.queued.map((row) => limit(() => visitOne(scanId, started.origin, row))),
          ).then(ignore),
        );
      }

      return { ok: true as const, queued: started.queued.length };
    },
  };
}

export type VisitService = ReturnType<typeof createVisits>;
