import { describe, expect, test } from 'bun:test';
import { createApp } from '../../src/app';
import { stubApp, stubScanId, stubScanService, stubServices } from '../helpers/app';

const app = stubApp();

const post = (body: unknown) =>
  app.request('/rest/v01/scans', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('POST /scans', () => {
  test('saves the scan and returns it', async () => {
    const res = await post({ url: 'https://example-watches.in' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      canonicalUrl: 'https://example-watches.in',
      status: 'loading',
    });
  });

  test('passes the parsed request to the injected service and returns its result', async () => {
    const calls: unknown[] = [];
    const injected = createApp({
      ...stubServices,
      scans: {
        list: stubScanService.list,
        get: stubScanService.get,
        async create(request) {
          calls.push(request);
          return stubScanService.create({ url: 'https://from-service.example' });
        },
      },
    });

    const res = await injected.request('/rest/v01/scans', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example-watches.in' }),
    });

    expect(calls).toEqual([{ url: 'https://example-watches.in' }]);
    expect(await res.json()).toMatchObject({ canonicalUrl: 'https://from-service.example' });
  });

  test('rejects a missing URL', async () => {
    expect((await post({})).status).toBe(400);
  });

  test('rejects text that is not a URL', async () => {
    expect((await post({ url: 'not a url' })).status).toBe(400);
  });

  test('rejects a non-http URL', async () => {
    expect((await post({ url: 'ftp://example.com' })).status).toBe(400);
  });

  test('rejects any field besides url', async () => {
    expect((await post({ url: 'https://example.com', name: 'Shop' })).status).toBe(400);
  });

  test('rejects a body that is not JSON', async () => {
    const res = await post('{nope');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
  });
});

describe('GET /scans', () => {
  test('returns the scans from the service', async () => {
    const res = await app.request('/rest/v01/scans');

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject([{ canonicalUrl: 'https://example-watches.in' }]);
  });
});

describe('GET /scans/:id', () => {
  test('returns the scan with that id', async () => {
    const res = await app.request(`/rest/v01/scans/${stubScanId}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: stubScanId,
      canonicalUrl: 'https://example-watches.in',
    });
  });

  test('passes the id to the injected service', async () => {
    const ids: string[] = [];
    const injected = createApp({
      ...stubServices,
      scans: {
        ...stubScanService,
        async get(requested) {
          ids.push(requested);
          return null;
        },
      },
    });
    const id = '11111111-1111-4111-8111-111111111111';

    await injected.request(`/rest/v01/scans/${id}`);

    expect(ids).toEqual([id]);
  });

  test('responds not found when no scan has that id', async () => {
    const res = await app.request('/rest/v01/scans/11111111-1111-4111-8111-111111111111');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  test('rejects an id that is not a UUID without asking the service', async () => {
    let asked = false;
    const injected = createApp({
      ...stubServices,
      scans: {
        ...stubScanService,
        async get() {
          asked = true;
          return null;
        },
      },
    });

    const res = await injected.request('/rest/v01/scans/abc');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect(asked).toBe(false);
  });
});
