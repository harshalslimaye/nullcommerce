import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createApp } from '../../src/app';
import type { MessagesService } from '../../src/services/messages';
import { stubApp, stubServices } from '../helpers/app';

const personaId = '22222222-2222-4222-8222-222222222222';
const messageId = '019a0000-0000-7000-8000-000000000001';
const shotId = '33333333-3333-4333-8333-333333333333';

const message = {
  id: messageId,
  role: 'persona' as const,
  type: 'info' as const,
  text: 'I will search first.',
  url: null,
  data: null,
  createdAt: new Date('2026-11-12T10:00:00Z'),
  screenshots: [],
};

const appWith = (messages: Partial<MessagesService>) =>
  createApp({ ...stubServices, messages: { ...stubServices.messages, ...messages } });

describe('GET /personas/:id/messages', () => {
  test('returns the shopper’s messages with 200', async () => {
    let asked: unknown[] = [];
    const app = appWith({
      listForPersona: async (...args) => {
        asked = args;
        return [message];
      },
    });

    const res = await app.request(`/rest/v01/personas/${personaId}/messages`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ ...message, createdAt: '2026-11-12T10:00:00.000Z' }]);
    expect(asked).toEqual([personaId, undefined]);
  });

  test('passes on the message to list after', async () => {
    let after: string | undefined;
    const app = appWith({
      listForPersona: async (_, given) => {
        after = given;
        return [];
      },
    });

    await app.request(`/rest/v01/personas/${personaId}/messages?after=${messageId}`);

    expect(after).toBe(messageId);
  });

  test('returns 404 for a persona that does not exist', async () => {
    const res = await stubApp().request(`/rest/v01/personas/${personaId}/messages`);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  test.each([
    ['a malformed persona id', '/rest/v01/personas/nope/messages'],
    ['a malformed after', `/rest/v01/personas/${personaId}/messages?after=nope`],
    ['an unknown query parameter', `/rest/v01/personas/${personaId}/messages?limit=5`],
  ])('returns 400 for %s', async (_, path) => {
    const res = await stubApp().request(path);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
  });
});

describe('GET /screenshots/:id', () => {
  test('returns the image with its type, cached for good', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-shot-'));
    const path = join(dir, 'a.png');
    await writeFile(path, 'image bytes');
    const app = appWith({ screenshotFile: async () => ({ path, contentType: 'image/png' }) });

    const res = await app.request(`/rest/v01/screenshots/${shotId}`);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(await res.text()).toBe('image bytes');
    await rm(dir, { recursive: true, force: true });
  });

  test('returns 404 for a screenshot that cannot be served', async () => {
    const res = await stubApp().request(`/rest/v01/screenshots/${shotId}`);

    expect(res.status).toBe(404);
  });

  test('returns 400 for a malformed id', async () => {
    expect((await stubApp().request('/rest/v01/screenshots/nope')).status).toBe(400);
  });

  test('returns 404 when the file cannot be read', async () => {
    const app = appWith({
      screenshotFile: async () => ({ path: '/nowhere/x.png', contentType: 'image/png' }),
    });

    expect((await app.request(`/rest/v01/screenshots/${shotId}`)).status).toBe(404);
  });
});
