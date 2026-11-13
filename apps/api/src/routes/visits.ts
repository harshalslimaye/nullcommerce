import { scanIdParamSchema } from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { StartVisitsError, VisitService } from '../services/visits';

const errorStatuses = {
  not_found: 404,
  scan_not_ready: 409,
  no_shoppers: 409,
  store_not_verified: 409,
  model_unavailable: 503,
  screenshots_unavailable: 503,
} as const satisfies Record<StartVisitsError, number>;

// Mounted under `/scans/:id/visits`.
export const createScanVisitsRoute = (service: VisitService) =>
  new Hono().post('/', async (c) => {
    const params = scanIdParamSchema.safeParse({ id: c.req.param('id') });
    if (!params.success) {
      return c.json({ error: 'invalid_request' as const, issues: params.error.issues }, 400);
    }

    const result = await service.start(params.data.id);
    if (!result.ok) return c.json({ error: result.error }, errorStatuses[result.error]);

    // The visits run in the background; their state is on each shopper.
    return c.json({ queued: result.queued }, 202);
  });
