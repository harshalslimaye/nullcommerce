import { listReviewsQuerySchema } from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { ReviewService } from '../services/reviews';

export const createReviewsRoute = (service: ReviewService) =>
  new Hono().get('/', async (c) => {
    const parsed = listReviewsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' as const, issues: parsed.error.issues }, 400);
    }

    return c.json(await service.list(parsed.data), 200);
  });
