import {
  createPersonasRequestSchema,
  personaIdParamSchema,
  scanIdParamSchema,
} from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { CreatePersonasError, PersonaService } from '../services/personas';

const errorStatuses = {
  not_found: 404,
  scan_not_ready: 409,
  personas_exist: 409,
  country_required: 422,
  unsupported_country: 422,
  no_priced_categories: 422,
  model_unavailable: 503,
  data_unavailable: 503,
} as const satisfies Record<CreatePersonasError, number>;

// Every field of the body is optional, so no body at all means the defaults. Undefined when the body
// is not valid JSON.
const readBody = (text: string): unknown => {
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

// Mounted under `/scans/:id/personas`.
export const createScanPersonasRoute = (service: PersonaService) =>
  new Hono()
    .post('/', async (c) => {
      const params = scanIdParamSchema.safeParse({ id: c.req.param('id') });
      if (!params.success) {
        return c.json({ error: 'invalid_request' as const, issues: params.error.issues }, 400);
      }

      const body = createPersonasRequestSchema.safeParse(readBody(await c.req.text()));
      if (!body.success) {
        return c.json({ error: 'invalid_request' as const, issues: body.error.issues }, 400);
      }

      const result = await service.create(params.data.id, body.data);
      if (!result.ok) return c.json({ error: result.error }, errorStatuses[result.error]);

      return c.json(result.personas, 200);
    })
    .get('/', async (c) => {
      const params = scanIdParamSchema.safeParse({ id: c.req.param('id') });
      if (!params.success) {
        return c.json({ error: 'invalid_request' as const, issues: params.error.issues }, 400);
      }

      const personas = await service.listForScan(params.data.id);
      if (!personas) return c.json({ error: 'not_found' as const }, 404);

      return c.json(personas, 200);
    });

// Mounted under `/personas`.
export const createPersonasRoute = (service: PersonaService) =>
  new Hono().get('/:id', async (c) => {
    const params = personaIdParamSchema.safeParse(c.req.param());
    if (!params.success) {
      return c.json({ error: 'invalid_request' as const, issues: params.error.issues }, 400);
    }

    const persona = await service.get(params.data.id);
    if (!persona) return c.json({ error: 'not_found' as const }, 404);

    return c.json(persona, 200);
  });
