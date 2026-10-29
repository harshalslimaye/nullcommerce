import { describe, expect, test } from 'bun:test';
import { checkAvailability, USER_AGENT } from '../../src/crawler/availability';

const origin = 'https://example-watches.in';

// A fetch that answers robots.txt with the given body and status, so no network is used.
const robotsFetch = (body: string, status = 200) =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

describe('checkAvailability', () => {
  test('allows everything when there is no robots.txt', async () => {
    const result = await checkAvailability(origin, robotsFetch('Not found', 404));

    expect(result.allowed).toBe(true);
    if (result.allowed) expect(result.isAllowed(`${origin}/checkout`)).toBe(true);
  });

  test('allows a store whose robots.txt has no rules for us', async () => {
    const result = await checkAvailability(origin, robotsFetch('User-agent: *\nDisallow:'));

    expect(result.allowed).toBe(true);
  });

  test('blocks a store that disallows every crawler', async () => {
    const result = await checkAvailability(origin, robotsFetch('User-agent: *\nDisallow: /'));

    expect(result).toMatchObject({ allowed: false, errorKind: 'robots_disallowed' });
  });

  test('blocks a store that disallows NullCommerceBot by name', async () => {
    const result = await checkAvailability(
      origin,
      robotsFetch('User-agent: *\nDisallow:\n\nUser-agent: nullcommercebot\nDisallow: /'),
    );

    expect(result).toMatchObject({
      allowed: false,
      errorKind: 'robots_disallowed',
      errorMessage: "The store's robots.txt blocks NullCommerceBot. Allow it to run a scan.",
    });
  });

  test('allows NullCommerceBot when it is named even though other crawlers are blocked', async () => {
    const result = await checkAvailability(
      origin,
      robotsFetch('User-agent: *\nDisallow: /\n\nUser-agent: NullCommerceBot\nAllow: /'),
    );

    expect(result.allowed).toBe(true);
  });

  test('blocks a store that disallows known AI crawlers', async () => {
    const result = await checkAvailability(origin, robotsFetch('User-agent: GPTBot\nDisallow: /'));

    expect(result).toMatchObject({ allowed: false, errorKind: 'robots_disallowed' });
    if (!result.allowed) expect(result.errorMessage).toContain('GPTBot');
  });

  test('ignores AI crawler blocks when the store names NullCommerceBot', async () => {
    const result = await checkAvailability(
      origin,
      robotsFetch('User-agent: GPTBot\nDisallow: /\n\nUser-agent: NullCommerceBot\nAllow: /'),
    );

    expect(result.allowed).toBe(true);
  });

  test('reports which paths are disallowed', async () => {
    const result = await checkAvailability(
      origin,
      robotsFetch('User-agent: *\nDisallow: /checkout\nDisallow: /account'),
    );

    if (!result.allowed) throw new Error('Expected the store to be allowed');
    expect(result.isAllowed(`${origin}/collections/watches`)).toBe(true);
    expect(result.isAllowed(`${origin}/checkout`)).toBe(false);
    expect(result.isAllowed(`${origin}/account/login`)).toBe(false);
  });

  test('does not allow URLs on other hosts', async () => {
    const result = await checkAvailability(origin, robotsFetch('User-agent: *\nDisallow:'));

    if (!result.allowed) throw new Error('Expected the store to be allowed');
    expect(result.isAllowed('https://other-store.in/')).toBe(false);
  });

  test('returns the crawl delay and sitemaps', async () => {
    const result = await checkAvailability(
      origin,
      robotsFetch(`User-agent: *\nCrawl-delay: 2\nDisallow:\n\nSitemap: ${origin}/sitemap.xml`),
    );

    expect(result).toMatchObject({
      allowed: true,
      crawlDelaySeconds: 2,
      sitemaps: [`${origin}/sitemap.xml`],
    });
  });

  test('does not crawl when robots.txt returns a server error', async () => {
    const result = await checkAvailability(origin, robotsFetch('Oops', 503));

    expect(result).toMatchObject({ allowed: false, errorKind: 'unreachable' });
  });

  test('does not crawl when the store cannot be reached', async () => {
    const failingFetch = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    const result = await checkAvailability(origin, failingFetch);

    expect(result).toMatchObject({ allowed: false, errorKind: 'unreachable' });
  });

  test('fetches robots.txt as NullCommerceBot', async () => {
    let request: { url: string; userAgent: string | null } | undefined;
    const recordingFetch = (async (url: string, init?: RequestInit) => {
      request = { url, userAgent: new Headers(init?.headers).get('user-agent') };
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    await checkAvailability(origin, recordingFetch);

    expect(request).toEqual({ url: `${origin}/robots.txt`, userAgent: USER_AGENT });
  });
});
