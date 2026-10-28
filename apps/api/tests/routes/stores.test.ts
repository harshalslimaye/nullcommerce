import { describe, expect, test } from 'bun:test';
import { app } from '../../src/app';

const post = (body: unknown) =>
  app.request('/stores', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('POST /stores', () => {
  test('sends the store URL back', async () => {
    const res = await post({ url: 'https://example-watches.in' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: 'https://example-watches.in' });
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
