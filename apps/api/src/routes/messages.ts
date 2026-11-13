import { readFile } from 'node:fs/promises';
import {
  messagesQuerySchema,
  personaIdParamSchema,
  screenshotIdParamSchema,
} from '@nullcommerce/shared';
import { Hono } from 'hono';
import type { MessagesService } from '../services/messages';

// Mounted under `/personas/:id/messages`. A shopper's story of their visit, in order; `?after=<id>`
// returns only newer messages, for polling while the visit runs.
export const createPersonaMessagesRoute = (service: MessagesService) =>
  new Hono().get('/', async (c) => {
    const params = personaIdParamSchema.safeParse({ id: c.req.param('id') });
    const query = messagesQuerySchema.safeParse(c.req.query());
    if (!params.success || !query.success) {
      const issues = [...(params.error?.issues ?? []), ...(query.error?.issues ?? [])];
      return c.json({ error: 'invalid_request' as const, issues }, 400);
    }

    const list = await service.listForPersona(params.data.id, query.data.after);
    if (!list) return c.json({ error: 'not_found' as const }, 404);

    return c.json(list, 200);
  });

// Mounted under `/screenshots`. The image itself, which never changes once saved.
export const createScreenshotsRoute = (service: MessagesService) =>
  new Hono().get('/:id', async (c) => {
    const params = screenshotIdParamSchema.safeParse(c.req.param());
    if (!params.success) {
      return c.json({ error: 'invalid_request' as const, issues: params.error.issues }, 400);
    }

    const file = await service.screenshotFile(params.data.id);
    const image = file ? await readFile(file.path).catch(() => null) : null;
    if (!file || !image) return c.json({ error: 'not_found' as const }, 404);

    return c.body(image, 200, {
      'content-type': file.contentType,
      'cache-control': 'private, max-age=31536000, immutable',
    });
  });
