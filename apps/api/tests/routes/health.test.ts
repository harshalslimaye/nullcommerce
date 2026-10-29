import { describe, expect, test } from 'bun:test';
import { stubApp } from '../helpers/app';

describe('GET /health', () => {
  test('responds with ok', async () => {
    const res = await stubApp().request('/rest/v01/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});
