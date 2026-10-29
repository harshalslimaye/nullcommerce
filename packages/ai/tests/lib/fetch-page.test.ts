import { describe, expect, test } from 'bun:test';
import { USER_AGENT } from '../../src/lib/availability';
import { createFetchPage, type FetchPageOptions } from '../../src/lib/fetch-page';

const origin = 'https://example-watches.in';

// A fetch that fails the test if it is ever called, for checks that must refuse before any request.
const noNetwork = (async () => {
  throw new Error('fetch should not be called');
}) as unknown as typeof fetch;

// A fetch that answers every request with the given response and records what was asked.
const fakeStore = (respond: () => Response) => {
  const requests: { url: string; at: number; headers: Headers }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    requests.push({ url, at: Date.now(), headers: new Headers(init?.headers) });
    return respond();
  }) as unknown as typeof fetch;
  return { fetchFn, requests };
};

const notFound = () => new Response('Not found', { status: 404 });

// A page reached after redirects; fetch sets response.url to where they ended.
const landedOn = (url: string) => () => {
  const response = new Response('<html><body>Sign in</body></html>', {
    headers: { 'content-type': 'text/html' },
  });
  Object.defineProperty(response, 'url', { value: url });
  return response;
};

const setup = (options: Partial<FetchPageOptions> = {}) =>
  createFetchPage({
    origin,
    isAllowed: () => true,
    minDelaySeconds: 0,
    fetchFn: noNetwork,
    ...options,
  });

describe('createFetchPage URL checks', () => {
  test('refuses a page on another site', async () => {
    expect(await setup()('https://other-store.in/collections/watches')).toMatchObject({
      ok: false,
      reason: 'off_site',
    });
  });

  test('refuses the same host over a different scheme', async () => {
    expect(await setup()('http://example-watches.in/')).toMatchObject({ reason: 'off_site' });
  });

  test('refuses text that is not a URL', async () => {
    expect(await setup()('http://')).toMatchObject({ reason: 'off_site' });
  });

  test.each([
    '/cart',
    '/checkout',
    '/checkouts/abc123',
    '/account/login',
    '/Account',
    '/login',
    '/signup',
    '/register',
    '/password',
    '/pages/subscribe',
    '/orders/42',
  ])('refuses the checkout or account page %s', async (path) => {
    expect(await setup()(`${origin}${path}`)).toMatchObject({ ok: false, reason: 'blocked_path' });
  });

  test('does not block pages whose names only contain a blocked word', async () => {
    const store = fakeStore(notFound);

    await setup({ fetchFn: store.fetchFn })(`${origin}/collections/cartier-watches`);

    expect(store.requests).toHaveLength(1);
  });

  test('refuses a page robots.txt disallows', async () => {
    const fetchPage = setup({ isAllowed: (url) => !url.includes('/collections/sale') });

    expect(await fetchPage(`${origin}/collections/sale`)).toMatchObject({
      ok: false,
      reason: 'robots_disallowed',
    });
  });

  test('resolves relative URLs against the store and checks robots.txt with the full URL', async () => {
    const checked: string[] = [];
    const fetchPage = setup({
      isAllowed: (url) => {
        checked.push(url);
        return false;
      },
    });

    await fetchPage('/collections/watches#top');

    expect(checked).toEqual([`${origin}/collections/watches`]);
  });
});

describe('createFetchPage budget and delay', () => {
  test('refuses every page once the budget is used up', async () => {
    expect(await setup({ maxPages: 0 })(`${origin}/`)).toMatchObject({
      ok: false,
      reason: 'budget_exhausted',
    });
  });

  test('counts pages requested at the same time against the budget', async () => {
    const store = fakeStore(notFound);
    const fetchPage = setup({ maxPages: 2, fetchFn: store.fetchFn });

    const results = await Promise.all(
      ['/a', '/b', '/c'].map((path) => fetchPage(`${origin}${path}`)),
    );

    expect(store.requests).toHaveLength(2);
    expect(results).toContainEqual(expect.objectContaining({ reason: 'budget_exhausted' }));
  });

  test('does not fetch or count a page it has already tried', async () => {
    const store = fakeStore(notFound);
    const fetchPage = setup({ maxPages: 1, fetchFn: store.fetchFn });

    const first = await fetchPage(`${origin}/a`);
    const again = await fetchPage(`${origin}/a#reviews`);

    expect(store.requests).toHaveLength(1);
    expect(again).toBe(first);
  });

  test('spaces requests made at the same time by the delay', async () => {
    const store = fakeStore(notFound);
    const fetchPage = setup({ minDelaySeconds: 0.05, fetchFn: store.fetchFn });
    const startedAt = Date.now();

    await Promise.all(['/a', '/b', '/c'].map((path) => fetchPage(`${origin}${path}`)));

    // The first goes at once, then one 50ms delay apart.
    const offsets = store.requests.map((request) => Math.round((request.at - startedAt) / 50));
    expect(offsets).toEqual([0, 1, 2]);
  });

  test('uses the robots.txt crawl delay when it is longer than ours', async () => {
    const store = fakeStore(notFound);
    const fetchPage = setup({ crawlDelaySeconds: 0.1, fetchFn: store.fetchFn });

    await fetchPage(`${origin}/a`);
    await fetchPage(`${origin}/b`);

    const [first, second] = store.requests;
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThanOrEqual(95);
  });
});

describe('createFetchPage request', () => {
  test('fetches as NullCommerceBot', async () => {
    const store = fakeStore(notFound);

    await setup({ fetchFn: store.fetchFn })(`${origin}/collections/watches`);

    expect(store.requests[0]?.url).toBe(`${origin}/collections/watches`);
    expect(store.requests[0]?.headers.get('user-agent')).toBe(USER_AGENT);
  });

  test('reports a store that cannot be reached', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    expect(await setup({ fetchFn: failing })(`${origin}/`)).toMatchObject({
      ok: false,
      reason: 'unreachable',
    });
  });

  test('reports a non-2xx status', async () => {
    const store = fakeStore(notFound);

    expect(await setup({ fetchFn: store.fetchFn })(`${origin}/gone`)).toMatchObject({
      ok: false,
      reason: 'http_error',
      detail: `404 ${origin}/gone`,
    });
  });

  test('skips files that are not HTML', async () => {
    const store = fakeStore(
      () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    );

    expect(await setup({ fetchFn: store.fetchFn })(`${origin}/size-guide.pdf`)).toMatchObject({
      ok: false,
      reason: 'not_html',
      detail: 'application/pdf',
    });
  });
  test('skips a response with no content type', async () => {
    const store = fakeStore(() => {
      const response = new Response('???');
      response.headers.delete('content-type');
      return response;
    });

    expect(await setup({ fetchFn: store.fetchFn })(`${origin}/feed`)).toMatchObject({
      ok: false,
      reason: 'not_html',
      detail: 'no content type',
    });
  });
});

describe('createFetchPage redirects', () => {
  test('refuses a page that redirects to a login page', async () => {
    const store = fakeStore(landedOn(`${origin}/account/login?return_url=/wishlist`));

    expect(await setup({ fetchFn: store.fetchFn })(`${origin}/wishlist`)).toMatchObject({
      ok: false,
      reason: 'blocked_path',
    });
  });

  test('refuses a page that redirects to another site', async () => {
    const store = fakeStore(landedOn('https://other-store.in/'));

    expect(await setup({ fetchFn: store.fetchFn })(`${origin}/old-shop`)).toMatchObject({
      ok: false,
      reason: 'off_site',
    });
  });

  test('refuses a page that redirects somewhere robots.txt disallows', async () => {
    const store = fakeStore(landedOn(`${origin}/search?q=watch`));
    const fetchPage = setup({
      fetchFn: store.fetchFn,
      isAllowed: (url) => !url.startsWith(`${origin}/search`),
    });

    expect(await fetchPage(`${origin}/find`)).toMatchObject({
      ok: false,
      reason: 'robots_disallowed',
    });
  });

  test('does not ask again for a page whose redirect was refused', async () => {
    const store = fakeStore(landedOn(`${origin}/account/login`));
    const fetchPage = setup({ fetchFn: store.fetchFn });

    await fetchPage(`${origin}/wishlist`);
    await fetchPage(`${origin}/wishlist`);

    expect(store.requests).toHaveLength(1);
  });
});

describe('createFetchPage parsing', () => {
  const html =
    (body: string, head = "<title> Men's Watches | Example </title>") =>
    () =>
      new Response(`<html><head>${head}</head><body>${body}</body></html>`, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });

  const fetchWith = (respond: () => Response) =>
    setup({ fetchFn: fakeStore(respond).fetchFn })(`${origin}/collections/mens`);

  test('returns the title and readable text', async () => {
    const page = await fetchWith(
      html(
        "<h1>Men's Watches</h1><p>Seiko 5   Automatic</p><p>₹12,499</p><script>track()</script>",
      ),
    );

    expect(page).toMatchObject({
      ok: true,
      url: `${origin}/collections/mens`,
      title: "Men's Watches | Example",
    });
    if (!page.ok) throw new Error('Expected a page');
    expect(page.text).toContain('Seiko 5 Automatic');
    expect(page.text).toContain('₹12,499');
    expect(page.text).not.toContain('track()');
  });

  test('returns same-store links as absolute URLs with their text', async () => {
    const page = await fetchWith(
      html(`
        <a href="/products/seiko-5">Seiko 5</a>
        <a href="seiko-6#reviews"> Seiko
          6 </a>
        <a href="https://other-store.in/x">Elsewhere</a>
        <a href="/cart">Cart</a>
        <a href="/account/login">Sign in</a>
        <a href="mailto:hi@example-watches.in">Email</a>
        <a href="/products/seiko-5"><img alt=""></a>
        <a href="/collections/straps" aria-label="Straps"><img alt=""></a>
      `),
    );

    if (!page.ok) throw new Error('Expected a page');
    expect(page.links).toEqual([
      { url: `${origin}/products/seiko-5`, text: 'Seiko 5' },
      { url: `${origin}/collections/seiko-6`, text: 'Seiko 6' },
      { url: `${origin}/collections/straps`, text: 'Straps' },
    ]);
  });

  test('leaves menus out of the text but keeps their links', async () => {
    const page = await fetchWith(
      html(`
        <header><a href="/collections/straps">Straps</a> View my cart (0)</header>
        <nav><a href="/collections/coin">Coin Watches</a></nav>
        <main><p>Baagh Automatic</p><p>₹45,000</p></main>
        <footer><a href="/pages/contact">Contact Us</a> © Example</footer>
      `),
    );

    if (!page.ok) throw new Error('Expected a page');
    expect(page.text).toBe('Baagh Automatic\n\n₹45,000');
    expect(page.links.map((link) => link.text)).toEqual(['Straps', 'Coin Watches', 'Contact Us']);
  });

  test('cuts long text to a size a model can take', async () => {
    const page = await fetchWith(html(`<p>${'watch '.repeat(10_000)}</p>`));

    if (!page.ok) throw new Error('Expected a page');
    expect(page.text.length).toBe(20_000);
  });

  test('flags a page that is probably built with JavaScript', async () => {
    const page = await fetchWith(html('<div id="root"></div>'));

    expect(page).toMatchObject({ ok: true, likelyNeedsJs: true });
  });

  test('does not flag a page with enough text and links', async () => {
    const links = ['a', 'b', 'c', 'd', 'e']
      .map((p) => `<a href="/products/${p}">${p}</a>`)
      .join('');
    const page = await fetchWith(html(`<p>${'A fine automatic watch. '.repeat(30)}</p>${links}`));

    expect(page).toMatchObject({ ok: true, likelyNeedsJs: false });
  });

  test('reports the final URL after a redirect', async () => {
    const store = fakeStore(() => {
      const response = html('<p>Watches</p>')();
      Object.defineProperty(response, 'url', { value: `${origin}/collections/all-watches` });
      return response;
    });

    const page = await setup({ fetchFn: store.fetchFn })(`${origin}/collections/watches`);

    expect(page).toMatchObject({ ok: true, url: `${origin}/collections/all-watches` });
  });
});

describe('createFetchPage cache', () => {
  const page = (url?: string) => () => {
    const response = new Response('<html><body><p>Watches</p></body></html>', {
      headers: { 'content-type': 'text/html' },
    });
    if (url) Object.defineProperty(response, 'url', { value: url });
    return response;
  };

  test('returns a fetched page again without fetching or counting it', async () => {
    const store = fakeStore(page());
    const fetchPage = setup({ maxPages: 1, fetchFn: store.fetchFn });

    const first = await fetchPage(`${origin}/collections/watches`);
    const again = await fetchPage(`${origin}/collections/watches`);

    expect(first.ok).toBe(true);
    expect(again).toBe(first);
    expect(store.requests).toHaveLength(1);
  });

  test('does not fetch the page a redirect ended on again', async () => {
    const store = fakeStore(page(`${origin}/collections/all-watches`));
    const fetchPage = setup({ fetchFn: store.fetchFn });

    const first = await fetchPage(`${origin}/collections/watches`);
    const final = await fetchPage(`${origin}/collections/all-watches`);

    expect(final).toBe(first);
    expect(store.requests).toHaveLength(1);
  });
});

describe('createFetchPage per scan', () => {
  test('keeps a separate cache and budget for each scan', async () => {
    const store = fakeStore(notFound);
    const firstScan = setup({ maxPages: 1, fetchFn: store.fetchFn });
    const secondScan = setup({ maxPages: 1, fetchFn: store.fetchFn });

    await firstScan(`${origin}/a`);
    const second = await secondScan(`${origin}/a`);

    expect(store.requests).toHaveLength(2);
    expect(second).toMatchObject({ reason: 'http_error' });
  });
});
