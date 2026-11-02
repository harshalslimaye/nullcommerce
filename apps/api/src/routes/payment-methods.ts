import { listPaymentMethodsQuerySchema } from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { PaymentMethodService } from '../services/payment-methods';

export const createPaymentMethodsRoute = (service: PaymentMethodService) =>
  new Hono().get('/', async (c) => {
    const parsed = listPaymentMethodsQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' as const, issues: parsed.error.issues }, 400);
    }

    return c.json(await service.list(parsed.data), 200);
  });
