import { createScanRequestSchema } from '@nullcommerce/shared';
import { Hono } from 'hono';

export const scans = new Hono().post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createScanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'invalid_request' as const, issues: parsed.error.issues }, 400);
  }

  return c.json({ url: parsed.data.url }, 200);
});
