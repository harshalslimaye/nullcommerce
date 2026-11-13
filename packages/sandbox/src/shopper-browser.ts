// One simulated shopper's browser: the only way a shopper touches a store. It opens a fresh context
// with the shopper's device, puts the guard in front of every request, and offers a small set of
// actions. There is no free typing and no submit: a shopper can type only search words into a search
// box and its own postal code into a delivery checker. It counts pages and products against the
// shopper's limits and takes a screenshot after every action, as evidence.
import { randomUUID } from 'node:crypto';
import type { BlockReason, DeviceType } from '@nullcommerce/shared';
import type { APIResponse, Browser, BrowserContext, Page, Request } from 'playwright-core';
import { contextOptions } from './devices';
import { createGuard } from './guard';
import { type PageElement, type PageView, readPageView, refSelector } from './page-view';

export type BlockEvent = {
  url: string;
  method: string;
  reason: BlockReason;
  // A page or frame, rather than a request a page's script made.
  isDocument: boolean;
  // The page the shopper sees, rather than a frame inside it (a payment button, a chat widget). Only
  // a block of the main page stops an action; a blocked frame is left out and the page carries on.
  isMainFrame: boolean;
  // The page the shopper was on when it happened.
  pageUrl: string;
};

export type Screenshot = {
  id: string;
  // The page it shows, and the action it followed.
  url: string;
  after: string;
  image: Buffer;
  takenAt: Date;
};

// Why an action was not done. The shopper reads it and tries something else.
export type Refusal =
  | 'budget_exhausted' // the shopper has used up its time
  | 'blocked' // the guard does not allow that page
  | 'no_such_element' // no element with that ref on the current page
  | 'not_a_search_box' // only search boxes take typed words
  | 'not_a_postal_code_box' // only delivery checkers take the postal code
  | 'not_a_choice' // not a select, or no such option
  | 'no_history' // nothing to go back to
  | 'unreachable'; // the page did not load

export type ActionResult =
  | {
      ok: true;
      view: PageView;
      screenshot: Pick<Screenshot, 'id' | 'url'>;
      // Requests the guard blocked during this action.
      blocked: BlockEvent[];
    }
  | { ok: false; refusal: Refusal; blockReason?: BlockReason; blocked: BlockEvent[] };

export type ShopperBrowserOptions = {
  browser: Browser;
  // The store being visited, and robots.txt for it (from checkAvailability).
  origin: string;
  isAllowed: (url: string) => boolean;
  device: DeviceType;
  country: string;
  // The persona's own postal code, the only one it may type.
  postalCode: string;
  limits: { maxPages: number; maxProductsOpened: number };
  // Waits for the store's turn in the shared rate limiter before anything that may load a page.
  waitTurn?: () => Promise<void>;
  onBlock?: (event: BlockEvent) => void;
};

const navigationTimeoutMs = 30_000;
const actionTimeoutMs = 5_000;
const settleTimeoutMs = 10_000;
const maxSearchLength = 100;
const maxRedirects = 5;

// Requests whose redirects we follow ourselves (see the route below). Images, fonts, styles and
// scripts are left to the browser, so they load as usual.
const checkedTypes = new Set(['document', 'xhr', 'fetch', 'other']);

const isRedirect = (status: number) => status >= 300 && status < 400;

// For waits that may time out without harm, such as a page that keeps loading.
const ignore = () => undefined;

// Whether a page request is for the page itself, not a frame inside it. A service worker's request
// has no frame, and Playwright throws when asked for it.
const isMainFrameRequest = (request: Request) => {
  try {
    return request.frame().parentFrame() === null;
  } catch {
    return false;
  }
};

// The page without its fragment, so a jump within a page is not a new page.
const pageKey = (url: string) => {
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.href;
};

// A product without its query, so choosing a variant (?variant=…) is not a new product.
const productKey = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
};

export async function createShopperBrowser(options: ShopperBrowserOptions) {
  const { browser, origin, isAllowed, device, country, postalCode, limits } = options;
  const waitTurn = options.waitTurn ?? (async () => undefined);
  const guard = createGuard({ origin, isAllowed });

  const context: BrowserContext = await browser.newContext(contextOptions(device, country));
  context.setDefaultNavigationTimeout(navigationTimeoutMs);
  context.setDefaultTimeout(actionTimeoutMs);

  const blockedLog: BlockEvent[] = [];
  let actionBlocks: BlockEvent[] = [];
  const storeOrigin = new URL(origin).origin;

  const recordBlock = (event: Omit<BlockEvent, 'pageUrl'>) => {
    const full: BlockEvent = { ...event, pageUrl: page.url() };
    blockedLog.push(full);
    actionBlocks.push(full);
    options.onBlock?.(full);
  };

  // Every request passes the guard. Playwright calls this only for the first address of a redirect
  // chain, and the browser follows redirects without asking again, so a store's "/buy-now" could
  // send it to "/checkout" unchecked. For pages and the store's own script requests, we follow the
  // chain ourselves, check every address in it, and only then let the browser have the answer.
  await context.route('**/*', async (route) => {
    const request = route.request();
    const isDocument = request.isNavigationRequest() || request.resourceType() === 'document';
    const isMainFrame = isDocument && isMainFrameRequest(request);
    const decision = guard({ url: request.url(), method: request.method(), isDocument });
    if (!decision.allow) {
      recordBlock({
        url: request.url(),
        method: request.method(),
        reason: decision.reason,
        isDocument,
        isMainFrame,
      });
      return route.abort('blockedbyclient');
    }

    const sameStore = new URL(request.url()).origin === storeOrigin;
    if (!(isDocument || (sameStore && checkedTypes.has(request.resourceType())))) {
      return route.continue();
    }

    let address = request.url();
    let response: APIResponse | undefined = await route.fetch({ maxRedirects: 0 }).catch(ignore);
    if (!response) return route.abort('failed');

    for (let hop = 0; isRedirect(response.status()); hop += 1) {
      const location: string | undefined = response.headers().location;
      if (!location) break;
      const next: string = new URL(location, address).href;
      const nextDecision = guard({ url: next, method: 'GET', isDocument });
      if (!nextDecision.allow) {
        recordBlock({
          url: next,
          method: 'GET',
          reason: nextDecision.reason,
          isDocument,
          isMainFrame,
        });
        return route.abort('blockedbyclient');
      }
      if (hop >= maxRedirects) return route.abort('failed');
      address = next;
      response = await route.fetch({ url: next, maxRedirects: 0 }).catch(ignore);
      if (!response) return route.abort('failed');
    }

    // A page that redirected is sent straight to its final, checked address, so the browser shows
    // the right address. The browser asks for that address again itself.
    if (isDocument && address !== request.url()) {
      return route.fulfill({ status: 302, headers: { location: address } });
    }
    return route.fulfill({ response });
  });

  const page: Page = await context.newPage();
  // A shopper uses one tab. Links that open another are followed in this one (see `click`).
  context.on('page', (opened) => {
    if (opened !== page) void opened.close();
  });
  // Alerts and confirms are dismissed, so nothing is ever agreed to.
  page.on('dialog', (dialog) => void dialog.dismiss());

  // Pages loaded, counted on every change of the main page's address, including in-page changes
  // made by single-page stores.
  let pagesLoaded = 0;
  let lastPage = '';
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    const url = frame.url();
    if (!url.startsWith('http')) return;
    // The last line of defence: if the page ever lands somewhere the guard does not allow, leave at
    // once and record it.
    const landed = guard({ url, method: 'GET', isDocument: true });
    if (!landed.allow) {
      recordBlock({
        url,
        method: 'GET',
        reason: landed.reason,
        isDocument: true,
        isMainFrame: true,
      });
      void page.goBack().catch(ignore);
      return;
    }
    const key = pageKey(url);
    if (key !== lastPage) {
      lastPage = key;
      pagesLoaded += 1;
    }
  });
  const productsOpened = new Set<string>();

  const screenshots: Screenshot[] = [];
  let elements: PageElement[] = [];

  const isExhausted = () =>
    pagesLoaded >= limits.maxPages || productsOpened.size >= limits.maxProductsOpened;

  const refuse = (refusal: Refusal, blockReason?: BlockReason): ActionResult => {
    const blocked = actionBlocks;
    actionBlocks = [];
    return blockReason
      ? { ok: false, refusal, blockReason, blocked }
      : { ok: false, refusal, blocked };
  };

  // Lets the page finish loading and scripts react, then reads it and takes its screenshot.
  async function observe(after: string): Promise<ActionResult> {
    await page.waitForLoadState('load', { timeout: settleTimeoutMs }).catch(ignore);
    await page.waitForTimeout(300);

    const view = await readPageView(page);
    elements = view.elements;
    if (view.isProduct) productsOpened.add(productKey(view.url));

    const image = await page.screenshot({
      fullPage: true,
      type: 'jpeg',
      quality: 70,
      scale: 'css',
      timeout: settleTimeoutMs,
    });
    const screenshot: Screenshot = {
      id: randomUUID(),
      url: view.url,
      after,
      image,
      takenAt: new Date(),
    };
    screenshots.push(screenshot);

    const blocked = actionBlocks;
    actionBlocks = [];
    return { ok: true, view, screenshot: { id: screenshot.id, url: screenshot.url }, blocked };
  }

  const elementFor = (ref: number) => elements.find((element) => element.ref === ref);

  // Runs something that may load a page: checks the limits, waits for the store's turn, then reads
  // the result.
  // The last block of the page itself during this action, if any.
  const mainPageBlock = () => actionBlocks.findLast((event) => event.isMainFrame);

  async function navigate(after: string, run: () => Promise<unknown>): Promise<ActionResult> {
    if (isExhausted()) return refuse('budget_exhausted');
    actionBlocks = [];
    await waitTurn();
    try {
      await run();
    } catch (error) {
      // A page the guard blocked (say, a redirect to checkout) fails to load; anything else did not
      // answer.
      const blockedPage = mainPageBlock();
      if (blockedPage && String(error).includes('ERR_BLOCKED_BY_CLIENT')) {
        return refuse('blocked', blockedPage.reason);
      }
      return refuse('unreachable');
    }
    // The action asked for a page the guard stopped, such as a button that redirects to checkout. A
    // frame the guard stopped inside the page (a checkout widget, Shop Pay, a chat box) stays blocked
    // and is left out; the page itself loaded.
    const blockedPage = mainPageBlock();
    if (blockedPage) {
      await page.waitForLoadState('domcontentloaded', { timeout: settleTimeoutMs }).catch(ignore);
      return refuse('blocked', blockedPage.reason);
    }
    return observe(after);
  }

  async function open(rawUrl: string): Promise<ActionResult> {
    let url: string;
    try {
      url = new URL(rawUrl, origin).href;
    } catch {
      return refuse('blocked', 'off_site');
    }
    const decision = guard({ url, method: 'GET', isDocument: true });
    if (!decision.allow) {
      recordBlock({
        url,
        method: 'GET',
        reason: decision.reason,
        isDocument: true,
        isMainFrame: true,
      });
      return refuse('blocked', decision.reason);
    }
    return navigate(`open ${url}`, () => page.goto(url, { waitUntil: 'domcontentloaded' }));
  }

  async function click(ref: number): Promise<ActionResult> {
    const element = elementFor(ref);
    if (!element) return refuse('no_such_element');
    // A link is opened in this tab, even one meant for a new tab, and checked before it loads.
    if (element.kind === 'link' && element.href) return open(element.href);

    return navigate(`click ${element.name || ref}`, async () => {
      await page.locator(refSelector(ref)).click();
      await page.waitForLoadState('domcontentloaded', { timeout: settleTimeoutMs }).catch(ignore);
    });
  }

  // Types words into a search box and presses Enter. With no ref, uses the first search box.
  async function search(words: string, ref?: number): Promise<ActionResult> {
    const element = ref === undefined ? elements.find((item) => item.isSearchBox) : elementFor(ref);
    if (!element) return refuse(ref === undefined ? 'not_a_search_box' : 'no_such_element');
    if (!element.isSearchBox) return refuse('not_a_search_box', 'typing');

    const query = words.trim().slice(0, maxSearchLength);
    return navigate(`search "${query}"`, async () => {
      const box = page.locator(refSelector(element.ref));
      await box.fill(query);
      await box.press('Enter');
      await page.waitForLoadState('domcontentloaded', { timeout: settleTimeoutMs }).catch(ignore);
    });
  }

  // Types the shopper's own postal code into a delivery checker and presses Enter.
  async function checkDelivery(ref: number): Promise<ActionResult> {
    const element = elementFor(ref);
    if (!element) return refuse('no_such_element');
    if (!element.isPostalCodeBox) return refuse('not_a_postal_code_box', 'typing');

    return navigate('check delivery', async () => {
      const box = page.locator(refSelector(ref));
      await box.fill(postalCode);
      await box.press('Enter');
    });
  }

  // Picks an option of a select, such as a size, a variant or a sort order.
  async function choose(ref: number, option: string): Promise<ActionResult> {
    const element = elementFor(ref);
    if (!element) return refuse('no_such_element');
    if (element.kind !== 'select' || !element.options?.includes(option)) {
      return refuse('not_a_choice');
    }
    return navigate(`choose "${option}"`, async () => {
      await page.locator(refSelector(ref)).selectOption({ label: option });
      await page.waitForLoadState('domcontentloaded', { timeout: settleTimeoutMs }).catch(ignore);
    });
  }

  // Scrolls by most of a screen. Loads nothing, so it never counts against the limits.
  async function scroll(direction: 'down' | 'up'): Promise<ActionResult> {
    actionBlocks = [];
    await page.evaluate(
      `window.scrollBy(0, ${direction === 'down' ? '' : '-'}Math.round(window.innerHeight * 0.9))`,
    );
    return observe(`scroll ${direction}`);
  }

  async function back(): Promise<ActionResult> {
    if (isExhausted()) return refuse('budget_exhausted');
    actionBlocks = [];
    await waitTurn();
    const before = page.url();
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(ignore);
    // Back from the first page leads to the blank page the browser started on.
    if (!page.url().startsWith('http')) {
      await page.goForward({ waitUntil: 'domcontentloaded' }).catch(ignore);
      return refuse('no_history');
    }
    if (page.url() === before) return refuse('no_history');
    return observe('back');
  }

  // A close-up of one element on the current page, such as the line with a wrong weight.
  async function elementScreenshot(ref: number): Promise<Buffer | null> {
    if (!elementFor(ref)) return null;
    return page
      .locator(refSelector(ref))
      .screenshot({ type: 'png', scale: 'css' })
      .catch(() => null);
  }

  return {
    open,
    click,
    search,
    checkDelivery,
    choose,
    scroll,
    back,
    elementScreenshot,
    // The latest screenshot of a page, for an issue about a page the shopper saw earlier.
    latestScreenshotOf: (url: string) =>
      screenshots.findLast((shot) => pageKey(shot.url) === pageKey(url)) ?? null,
    screenshot: (id: string) => screenshots.find((shot) => shot.id === id) ?? null,
    // Whether the guard blocked anything while the shopper was on this page.
    blockedOn: (url: string) => blockedLog.some((event) => pageKey(event.pageUrl) === pageKey(url)),
    usage: () => ({
      pagesLoaded,
      productsOpened: productsOpened.size,
      exhausted: isExhausted(),
    }),
    close: () => context.close(),
  };
}

export type ShopperBrowser = Awaited<ReturnType<typeof createShopperBrowser>>;
