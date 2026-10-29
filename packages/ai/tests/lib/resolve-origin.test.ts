import { describe, expect, test } from 'bun:test';
import { USER_AGENT } from '../../src/lib/availability';
import { resolveOrigin } from '../../src/lib/resolve-origin';

// A fetch whose response says it ended at the given URL, as fetch does after following redirects.
const landsOn = (url: string) => {
  const requests: { url: string; userAgent: string | null }[] = [];
  const fetchFn = (async (requested: string, init?: RequestInit) => {
    requests.push({ url: requested, userAgent: new Headers(init?.headers).get('user-agent') });
    const response = new Response('<html></html>');
    Object.defineProperty(response, 'url', { value: url });
    return response;
  }) as unknown as typeof fetch;
  return { fetchFn, requests };
};

describe('resolveOrigin', () => {
  test('keeps an address that does not redirect', async () => {
    const { fetchFn } = landsOn('https://jaipur.watch/');

    expect(await resolveOrigin('https://jaipur.watch', fetchFn)).toEqual({
      ok: true,
      origin: 'https://jaipur.watch',
    });
  });

  test('follows a redirect to the www address', async () => {
    const { fetchFn } = landsOn('https://www.houseofem5.com/');

    expect(await resolveOrigin('https://houseofem5.com', fetchFn)).toEqual({
      ok: true,
      origin: 'https://www.houseofem5.com',
    });
  });

  test('follows a redirect away from www', async () => {
    const { fetchFn } = landsOn('https://example-watches.in/');

    expect(await resolveOrigin('https://www.example-watches.in', fetchFn)).toMatchObject({
      origin: 'https://example-watches.in',
    });
  });

  test('follows a redirect from http to https', async () => {
    const { fetchFn } = landsOn('https://www.houseofem5.com/');

    expect(await resolveOrigin('http://houseofem5.com', fetchFn)).toMatchObject({
      origin: 'https://www.houseofem5.com',
    });
  });

  test('refuses a redirect to another domain', async () => {
    const { fetchFn } = landsOn('https://www.snitch.com/');

    expect(await resolveOrigin('https://www.snitch.co.in', fetchFn)).toEqual({
      ok: false,
      errorKind: 'redirected_elsewhere',
      errorMessage:
        'https://www.snitch.co.in redirects to https://www.snitch.com. Scan that address instead.',
    });
  });

  test('refuses a redirect to a subdomain other than www', async () => {
    const { fetchFn } = landsOn('https://shop.example-watches.in/');

    expect(await resolveOrigin('https://example-watches.in', fetchFn)).toMatchObject({
      ok: false,
      errorKind: 'redirected_elsewhere',
    });
  });

  test('reports a store that cannot be reached', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    expect(await resolveOrigin('https://example-watches.in', failing)).toMatchObject({
      ok: false,
      errorKind: 'unreachable',
    });
  });

  test('asks for the homepage as NullCommerceBot', async () => {
    const { fetchFn, requests } = landsOn('https://jaipur.watch/');

    await resolveOrigin('https://jaipur.watch', fetchFn);

    expect(requests).toEqual([{ url: 'https://jaipur.watch/', userAgent: USER_AGENT }]);
  });
});
