import { listLocationsQuerySchema } from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { LocationService } from '../services/locations';

export const createLocationsRoute = (service: LocationService) =>
  new Hono().get('/', async (c) => {
    const parsed = listLocationsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' as const, issues: parsed.error.issues }, 400);
    }

    return c.json(await service.list(parsed.data), 200);
  });
