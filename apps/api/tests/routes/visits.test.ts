import { describe, expect, test } from 'vitest';
import { createApp } from '../../src/app';
import type { StartVisitsError, VisitService } from '../../src/services/visits';
import { stubServices } from '../helpers/app';

const scanId = '11111111-1111-4111-8111-111111111111';

const appWith = (start: VisitService['start']) => createApp({ ...stubServices, visits: { start } });

const post = (app: ReturnType<typeof createApp>, id = scanId) =>
  app.request(`/rest/v01/scans/${id}/visits`, { method: 'POST' });

describe('POST /scans/:id/visits', () => {
  test('answers 202 with how many visits were queued', async () => {
    const res = await post(appWith(async () => ({ ok: true, queued: 3 })));

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ queued: 3 });
  });

  test('rejects an id that is not a UUID', async () => {
    const res = await post(
      appWith(async () => ({ ok: true, queued: 0 })),
      'nope',
    );

    expect(res.status).toBe(400);
  });

  test.each([
    ['not_found', 404],
    ['scan_not_ready', 409],
    ['no_shoppers', 409],
    ['store_not_verified', 409],
    ['model_unavailable', 503],
    ['screenshots_unavailable', 503],
  ] as const)('answers %s with %i', async (error: StartVisitsError, status) => {
    const res = await post(appWith(async () => ({ ok: false, error })));

    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });
});
