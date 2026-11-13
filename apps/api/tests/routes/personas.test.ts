import { defaultPersonaCount, maxPersonaCount } from '@nullcommerce/shared';
import { describe, expect, test } from 'vitest';
import { createApp } from '../../src/app';
import type { CreatePersonasError, PersonaService } from '../../src/services/personas';
import { stubApp, stubServices } from '../helpers/app';

const scanId = '11111111-1111-4111-8111-111111111111';
const personaId = '22222222-2222-4222-8222-222222222222';

const row = {
  id: personaId,
  scanId,
  templateId: null,
  status: 'loading' as const,
  persona: null,
  description: null,
  errorKind: null,
  errorMessage: null,
  failedAt: null,
  visitStatus: null,
  visitOutcome: null,
  visitErrorKind: null,
  visitErrorMessage: null,
  visitStartedAt: null,
  visitFinishedAt: null,
};

const appWith = (personas: Partial<PersonaService>) =>
  createApp({ ...stubServices, personas: { ...stubServices.personas, ...personas } });

const post = (app: ReturnType<typeof createApp>, body?: string, id = scanId) =>
  app.request(`/rest/v01/scans/${id}/personas`, {
    method: 'POST',
    ...(body === undefined ? {} : { body, headers: { 'Content-Type': 'application/json' } }),
  });

describe('POST /scans/:id/personas', () => {
  test('returns the new rows with 200', async () => {
    const app = appWith({ create: async () => ({ ok: true, personas: [row] }) });

    const res = await post(app, '{}');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([row]);
  });

  test.each([
    ['no body', undefined, { count: defaultPersonaCount }],
    ['an empty object', '{}', { count: defaultPersonaCount }],
    ['a country and count', '{"country":"IN","count":2}', { country: 'IN', count: 2 }],
  ])('passes the scan id and request to the service for %s', async (_, body, request) => {
    const calls: unknown[][] = [];
    const app = appWith({
      create: async (...args) => {
        calls.push(args);
        return { ok: true, personas: [] };
      },
    });

    await post(app, body);

    expect(calls).toEqual([[scanId, request]]);
  });

  test.each([
    ['a malformed id', '{}', 'not-a-uuid'],
    ['a body that is not JSON', '{nope', scanId],
    ['a body that is not an object', '[]', scanId],
    ['a malformed country', '{"country":"india"}', scanId],
    ['a count of zero', '{"count":0}', scanId],
    ['a count above the maximum', `{"count":${maxPersonaCount + 1}}`, scanId],
    ['an unknown field', '{"mix":{}}', scanId],
  ])('rejects %s without asking the service', async (_, body, id) => {
    let called = false;
    const app = appWith({
      create: async () => {
        called = true;
        return { ok: true, personas: [] };
      },
    });

    const res = await post(app, body, id);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect(called).toBe(false);
  });

  test.each<[CreatePersonasError, number]>([
    ['not_found', 404],
    ['scan_not_ready', 409],
    ['country_required', 422],
    ['unsupported_country', 422],
    ['no_priced_categories', 422],
    ['model_unavailable', 503],
    ['data_unavailable', 503],
  ])('answers %s with %i', async (error, status) => {
    const app = appWith({ create: async () => ({ ok: false, error }) });

    const res = await post(app, '{}');

    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });
});

describe('GET /scans/:id/personas', () => {
  test('returns the scan’s rows with 200', async () => {
    const calls: string[] = [];
    const app = appWith({
      listForScan: async (id) => {
        calls.push(id);
        return [row];
      },
    });

    const res = await app.request(`/rest/v01/scans/${scanId}/personas`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([row]);
    expect(calls).toEqual([scanId]);
  });

  test('returns 404 for an unknown scan', async () => {
    const res = await stubApp().request(`/rest/v01/scans/${scanId}/personas`);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  test('returns 400 for a malformed id', async () => {
    const res = await stubApp().request('/rest/v01/scans/not-a-uuid/personas');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
  });

  test('leaves GET /scans/:id working', async () => {
    const calls: string[] = [];
    const app = createApp({
      ...stubServices,
      scans: {
        ...stubServices.scans,
        get: async (id) => {
          calls.push(id);
          return null;
        },
      },
    });

    await app.request(`/rest/v01/scans/${scanId}`);

    expect(calls).toEqual([scanId]);
  });
});

describe('GET /personas/:id', () => {
  test('returns one row with 200', async () => {
    const app = appWith({ get: async () => row });

    const res = await app.request(`/rest/v01/personas/${personaId}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(row);
  });

  test('returns 404 for an unknown persona', async () => {
    const res = await stubApp().request(`/rest/v01/personas/${personaId}`);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  test('returns 400 for a malformed id', async () => {
    const res = await stubApp().request('/rest/v01/personas/not-a-uuid');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
  });
});
