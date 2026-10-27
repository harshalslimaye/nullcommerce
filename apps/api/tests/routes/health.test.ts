import { describe, expect, test } from 'bun:test';
import { app } from '../../src/app';

describe('GET /health', () => {
  test('responds with ok', async () => {
    const res = await app.request('/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});
