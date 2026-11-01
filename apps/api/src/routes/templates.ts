import { listTemplatesQuerySchema } from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { TemplateService } from '../services/templates';

export const createTemplatesRoute = (service: TemplateService) =>
  new Hono().get('/', async (c) => {
    const parsed = listTemplatesQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' as const, issues: parsed.error.issues }, 400);
    }

    return c.json(await service.list(parsed.data), 200);
  });
