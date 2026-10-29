import { createScanRequestSchema } from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { ScanService } from '../services/scans';

export const createScansRoute = (service: ScanService) =>
  new Hono()
    .get('/', async (c) => c.json(await service.list(), 200))
    .post('/', async (c) => {
      const body = await c.req.json().catch(() => null);
      const parsed = createScanRequestSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: 'invalid_request' as const, issues: parsed.error.issues }, 400);
      }

      return c.json(await service.create(parsed.data), 200);
    });
