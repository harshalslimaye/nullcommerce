import { type Db, schema } from '@nullcommerce/db';
import { eq } from 'drizzle-orm';

const { personas, scans } = schema;

// Scans and shoppers are finished by background runs inside this process, so anything still loading
// when the server starts lost its run and would stay loading for good. Saved as failed instead, so a
// scan can be run again and failed shoppers written again. Call once at startup, before serving.
// Assumes one API process: a second one starting would fail the first one's live runs.
export async function failInterruptedRuns(db: Db, now = new Date()) {
  const errorKind = 'interrupted';
  const failedScans = await db
    .update(scans)
    .set({
      status: 'failed',
      errorKind,
      errorMessage: 'The server restarted while this store was being read.',
      failedAt: now,
    })
    .where(eq(scans.status, 'loading'))
    .returning({ id: scans.id });

  const failedPersonas = await db
    .update(personas)
    .set({
      status: 'failed',
      errorKind,
      errorMessage: 'The server restarted while this shopper was being written.',
      failedAt: now,
    })
    .where(eq(personas.status, 'loading'))
    .returning({ id: personas.id });

  return { scans: failedScans.length, personas: failedPersonas.length };
}
