import { type Db, schema } from '@nullcommerce/db';
import type { CreateScanRequest } from '@nullcommerce/shared';

// A store can be scanned any number of times, so each call saves a new scan.
export function createScan(db: Db) {
  return {
    async create(request: CreateScanRequest) {
      const [scan] = await db
        .insert(schema.scans)
        .values({ canonicalUrl: new URL(request.url).origin })
        .returning();
      if (!scan) throw new Error('Scan insert returned no row');
      return scan;
    },

    async list() {
      return db.select().from(schema.scans);
    },
  };
}

export type ScanService = ReturnType<typeof createScan>;
