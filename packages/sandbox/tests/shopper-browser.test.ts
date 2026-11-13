import { type Browser, chromium } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import {
  createShopperBrowser,
  type ShopperBrowser,
  type ShopperBrowserOptions,
} from '../src/shopper-browser';
import { type FixtureStore, startFixtureStore } from './helpers/fixture-store';

let browser: Browser;
let store: FixtureStore;
let shopper: ShopperBrowser | undefined;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
  store = await startFixtureStore();
});

afterEach(async () => {
  await shopper?.close();
  shopper = undefined;
});

afterAll(async () => {
  await browser.close();
  await store.close();
});

async function start(overrides: Partial<ShopperBrowserOptions> = {}) {
  shopper = await createShopperBrowser({
    browser,
    origin: store.origin,
    isAllowed: (url) => !new URL(url).pathname.startsWith('/private'),
    device: 'mobile',
    country: 'IN',
    postalCode: '411001',
    limits: { maxPages: 20, maxProductsOpened: 10 },
    ...overrides,
  });
  return shopper;
}

// The page has to be open, so these return the view or fail the test.
async function openHome(current: ShopperBrowser) {
  const result = await current.open('/');
  if (!result.ok) throw new Error(`Could not open the home page: ${result.refusal}`);
  return result.view;
}

const refOf = (view: { elements: { ref: number; name: string }[] }, name: string) => {
  const element = view.elements.find((item) => item.name === name);
  if (!element) throw new Error(`No element named "${name}"`);
  return element.ref;
};

const reached = (path: string) =>
  store.requests.some((request) => request.split(' ')[1]?.startsWith(path));

describe('reading a page', () => {
  test('opens a page and reads its title, text and elements', async () => {
    const view = await openHome(await start());

    expect(view.title).toBe('Fixture store');
    expect(view.text).toContain('Fixture store');
    expect(view.isProduct).toBe(false);
    expect(view.elements.map((element) => element.name)).toEqual(
      expect.arrayContaining(['Silver coin', 'Add to cart', 'Search the store']),
    );
  });

  test('marks search boxes, and leaves out hidden elements', async () => {
    const view = await openHome(await start());

    expect(view.elements.find((element) => element.isSearchBox)?.name).toBe('Search the store');
    expect(view.elements.some((element) => element.name === 'Hidden')).toBe(false);
  });

  test('knows a product page from its schema, its og:type or its path', async () => {
    const current = await start();

    for (const path of ['/products/silver-coin', '/products/gold-coin', '/products/copper-coin']) {
      const result = await current.open(path);
      expect(result.ok && result.view.isProduct).toBe(true);
    }
  });

  test('takes a screenshot after every action', async () => {
    const current = await start();
    const result = await current.open('/');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const shot = current.screenshot(result.screenshot.id);
    expect(shot?.image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(current.latestScreenshotOf(`${store.origin}/#top`)?.id).toBe(result.screenshot.id);
  });

  test('takes a close-up of one element', async () => {
    const current = await start();
    const result = await current.open('/products/silver-coin');
    if (!result.ok) throw new Error(result.refusal);

    const spec = result.view.elements.find((element) => element.kind === 'select');
    const image = await current.elementScreenshot(spec?.ref ?? 0);

    expect(image?.subarray(1, 4).toString()).toBe('PNG');
  });
});

describe('the device', () => {
  test('emulates a phone, and says it is a simulated shopper', async () => {
    const current = await start({ device: 'mobile' });
    await openHome(current);

    const pageSays = await browser
      .contexts()[0]
      ?.pages()[0]
      ?.evaluate(() => ({
        width: window.innerWidth,
        touch: navigator.maxTouchPoints,
        userAgent: navigator.userAgent,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }));

    expect(pageSays?.width).toBe(412);
    expect(pageSays?.touch).toBeGreaterThan(0);
    expect(pageSays?.userAgent).toMatch(/Android.*NullCommerceBot\/1\.0$/);
    expect(['Asia/Kolkata', 'Asia/Calcutta']).toContain(pageSays?.timeZone);
  });

  test('emulates a desktop', async () => {
    const current = await start({ device: 'desktop' });
    await openHome(current);

    const width = await browser
      .contexts()[0]
      ?.pages()[0]
      ?.evaluate(() => window.innerWidth);

    expect(width).toBe(1280);
  });
});

describe('never transacting', () => {
  test('blocks a script adding to the cart, before it reaches the store', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Add to cart'));

    expect(result.ok && result.blocked).toEqual([
      expect.objectContaining({ method: 'POST', reason: 'non_get', isDocument: false }),
    ]);
    expect(reached('/cart')).toBe(false);
  });

  test('blocks any write a script makes, wherever it goes', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Track me'));

    expect(result.ok && result.blocked[0]?.reason).toBe('non_get');
    expect(store.requests.some((request) => request.startsWith('POST'))).toBe(false);
  });

  test('refuses to open checkout, and never asks the store for it', async () => {
    const current = await start();

    const result = await current.open('/checkout');

    expect(result).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'blocked_path' });
    expect(reached('/checkout')).toBe(false);
  });

  test('refuses a checkout link', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Checkout'));

    expect(result).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'blocked_path' });
    expect(reached('/checkout')).toBe(false);
  });

  test('stops a redirect to checkout', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Buy now'));

    expect(result).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'blocked_path' });
    expect(reached('/checkout')).toBe(false);
  });

  test('stops a chain of redirects that ends at checkout', async () => {
    const current = await start();

    const result = await current.open('/deal');

    expect(result).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'blocked_path' });
    expect(reached('/checkout')).toBe(false);
  });

  test('stops a script request that redirects to the cart', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Load more'));

    expect(result.ok && result.blocked[0]).toMatchObject({
      url: `${store.origin}/cart/add?id=1`,
      reason: 'blocked_path',
      isDocument: false,
    });
    expect(reached('/cart')).toBe(false);
  });

  test('blocks checkout and off-site frames, and still shows the page around them', async () => {
    const current = await start();

    const result = await current.open('/framed');

    expect(result.ok && result.view.title).toBe('Framed page');
    expect(result.ok && result.blocked).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          url: `${store.origin}/checkout`,
          reason: 'blocked_path',
          isDocument: true,
          isMainFrame: false,
        }),
        expect.objectContaining({
          url: 'https://elsewhere.example/chat',
          reason: 'off_site',
          isMainFrame: false,
        }),
      ]),
    );
    expect(reached('/checkout')).toBe(false);
  });

  test('still refuses the page itself when it is checkout', async () => {
    const current = await start();
    await current.open('/framed');

    const result = await current.open('/buy-now');

    expect(result).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'blocked_path' });
    expect(result.blocked).toContainEqual(expect.objectContaining({ isMainFrame: true }));
    expect(reached('/checkout')).toBe(false);
  });

  test('follows an allowed redirect to the right address', async () => {
    const current = await start();

    const result = await current.open('/old-coin');

    expect(result.ok && result.view.url).toBe(`${store.origin}/products/silver-coin`);
    expect(result.ok && result.view.title).toBe('Pure Silver Coin');
    expect(current.usage().pagesLoaded).toBe(1);
  });

  test('never submits the newsletter form, and types nothing into it', async () => {
    const current = await start();
    const view = await openHome(current);
    const email = view.elements.find((element) => element.inputType === 'email');

    const typed = await current.search('me@example.com', email?.ref);
    const submitted = await current.click(refOf(view, 'Subscribe'));

    expect(typed).toMatchObject({ ok: false, refusal: 'not_a_search_box', blockReason: 'typing' });
    expect(submitted).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'non_get' });
    expect(reached('/newsletter')).toBe(false);
  });

  test('dismisses confirm dialogs, so nothing is agreed to', async () => {
    const current = await start();
    const view = await openHome(current);

    await current.click(refOf(view, 'Ask me'));
    const agreed = await browser
      .contexts()[0]
      ?.pages()[0]
      ?.evaluate(() => document.body.dataset.agreed);

    expect(agreed).toBeUndefined();
  });
});

describe('staying on the store', () => {
  test('refuses a page on another site', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Elsewhere'));

    expect(result).toMatchObject({ ok: false, refusal: 'blocked', blockReason: 'off_site' });
  });

  test('honours robots.txt', async () => {
    const current = await start();

    const result = await current.open('/private/sale');

    expect(result).toMatchObject({
      ok: false,
      refusal: 'blocked',
      blockReason: 'robots_disallowed',
    });
    expect(reached('/private')).toBe(false);
  });

  test('follows a new-tab link in the same tab', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.click(refOf(view, 'Gold coin'));

    expect(result.ok && result.view.title).toBe('Gold coin');
    expect(browser.contexts()[0]?.pages()).toHaveLength(1);
  });

  test('waits for the store’s turn before loading a page', async () => {
    let turns = 0;
    const current = await start({
      waitTurn: async () => {
        turns += 1;
      },
    });

    await current.open('/');
    await current.scroll('down');

    expect(turns).toBe(1);
  });
});

describe('actions', () => {
  test('searches the store', async () => {
    const current = await start();
    await openHome(current);

    const result = await current.search('silver');

    expect(result.ok && result.view.url).toBe(`${store.origin}/search?q=silver`);
  });

  test('types only the shopper’s own postal code into a delivery checker', async () => {
    const current = await start({ postalCode: '560001' });
    const opened = await current.open('/products/silver-coin');
    if (!opened.ok) throw new Error(opened.refusal);
    const pin = opened.view.elements.find((element) => element.isPostalCodeBox);

    const result = await current.checkDelivery(pin?.ref ?? 0);
    const typed = await browser
      .contexts()[0]
      ?.pages()[0]
      ?.evaluate(() => document.body.dataset.pin);

    expect(typed).toBe('560001');
    // The store's checker posts the code, which the guard blocks, so the issue may be ours.
    expect(result.ok && result.blocked[0]?.reason).toBe('non_get');
    expect(current.blockedOn(`${store.origin}/products/silver-coin`)).toBe(true);
  });

  test('refuses to type a postal code anywhere but a delivery checker', async () => {
    const current = await start();
    const view = await openHome(current);

    const result = await current.checkDelivery(refOf(view, 'Search the store'));

    expect(result).toMatchObject({ ok: false, refusal: 'not_a_postal_code_box' });
  });

  test('chooses an option, and refuses one that is not there', async () => {
    const current = await start();
    const opened = await current.open('/products/silver-coin');
    if (!opened.ok) throw new Error(opened.refusal);
    const size = opened.view.elements.find((element) => element.kind === 'select');

    expect((await current.choose(size?.ref ?? 0, '20 g')).ok).toBe(true);
    expect(await current.choose(size?.ref ?? 0, '1 kg')).toMatchObject({ refusal: 'not_a_choice' });
  });

  test('opens an accordion and reads what it shows', async () => {
    const current = await start();
    const opened = await current.open('/products/silver-coin');
    if (!opened.ok) throw new Error(opened.refusal);

    expect(opened.view.text).not.toContain('Returns within 7 days');
    const result = await current.click(refOf(opened.view, 'Shipping & returns'));

    expect(result.ok && result.view.text).toContain('Returns within 7 days');
  });

  test('goes back', async () => {
    const current = await start();
    await openHome(current);
    await current.open('/products/gold-coin');

    const result = await current.back();

    expect(result.ok && result.view.title).toBe('Fixture store');
  });

  test('has nothing to go back to at first', async () => {
    const current = await start();
    await openHome(current);

    expect(await current.back()).toMatchObject({ ok: false, refusal: 'no_history' });
  });

  test('refuses an element that is not on the page', async () => {
    const current = await start();
    await openHome(current);

    expect(await current.click(999)).toMatchObject({ ok: false, refusal: 'no_such_element' });
  });
});

describe('limits', () => {
  test('counts pages, including in-page address changes', async () => {
    const current = await start();
    const opened = await current.open('/collections/coins');
    if (!opened.ok) throw new Error(opened.refusal);

    await current.click(refOf(opened.view, 'Next page'));

    expect(current.usage().pagesLoaded).toBe(2);
  });

  test('stops loading pages when the shopper runs out of time', async () => {
    const current = await start({ limits: { maxPages: 2, maxProductsOpened: 10 } });

    await current.open('/');
    await current.open('/collections/coins');
    const third = await current.open('/products/gold-coin');
    const scrolled = await current.scroll('down');

    expect(third).toMatchObject({ ok: false, refusal: 'budget_exhausted' });
    expect(scrolled.ok).toBe(true);
    expect(current.usage()).toEqual({ pagesLoaded: 2, productsOpened: 0, exhausted: true });
  });

  test('counts each product once, whatever variant is chosen', async () => {
    const current = await start({ limits: { maxPages: 20, maxProductsOpened: 2 } });

    await current.open('/products/silver-coin');
    await current.open('/products/silver-coin?variant=2');
    expect(current.usage().productsOpened).toBe(1);

    await current.open('/products/gold-coin');
    expect(current.usage()).toMatchObject({ productsOpened: 2, exhausted: true });
    expect(await current.open('/')).toMatchObject({ refusal: 'budget_exhausted' });
  });
});
