// Fetches one page of a store for the agents, and is the only way they reach the store. Every
// request goes through the same checks: same site, no checkout or account pages, robots.txt,
// and the scan's page budget.
import * as cheerio from 'cheerio';
import { convert } from 'html-to-text';
import { USER_AGENT } from './availability';

export type PageLink = {
  url: string;
  text: string;
};

// Why a page was not fetched. Agents read it and try another page.
export const fetchRefusalReasons = [
  'off_site', // not on the store being scanned
  'blocked_path', // cart, checkout, account, login and similar pages
  'robots_disallowed', // robots.txt does not let us fetch it
  'budget_exhausted', // the scan has fetched as many pages as it may
  'not_html', // an image, PDF or other file
  'http_error', // the store answered with a non-2xx status
  'unreachable', // timeout or network error
] as const;

export type FetchRefusalReason = (typeof fetchRefusalReasons)[number];

export type FetchedPage =
  | {
      ok: true;
      // The final URL, after any redirects.
      url: string;
      title: string;
      // Readable page text, cut to a size a model can take.
      text: string;
      // Links to other pages on the same store, with their text.
      links: PageLink[];
      // Little text or few links, so the store probably builds the page with JavaScript.
      likelyNeedsJs: boolean;
    }
  | {
      ok: false;
      reason: FetchRefusalReason;
      // Extra detail for logs, such as the HTTP status.
      detail?: string;
    };

export type FetchPageOptions = {
  // The store being scanned, e.g. https://example-watches.in. Only its pages are fetched.
  origin: string;
  // From checkAvailability. Required so no fetcher can skip robots.txt.
  isAllowed: (url: string) => boolean;
  // The delay robots.txt asks for between requests, if any.
  crawlDelaySeconds?: number | null;
  // Most pages one scan may fetch. Cached pages do not count again.
  maxPages?: number;
  // Our own least gap between requests, used when robots.txt asks for less. Lowered in tests.
  minDelaySeconds?: number;
  // Replaced in tests so no network is used.
  fetchFn?: typeof fetch;
};

const DEFAULT_MAX_PAGES = 50;
const PAGE_TIMEOUT_MS = 15_000;
const DEFAULT_MIN_DELAY_SECONDS = 1;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Pages that create orders, accounts or subscriptions. Never fetched, whatever robots.txt says,
// so a simulated shopper can never get near a transaction.
const BLOCKED_PATH =
  /\/(cart|checkouts?|account|accounts|login|logout|signin|sign-in|signup|sign-up|register|subscribe|password|orders?)(\/|$)/i;

type CheckedUrl = { ok: true; url: string } | Extract<FetchedPage, { ok: false }>;

// The checks every URL passes before it is fetched, and again after redirects.
function checkUrl(rawUrl: string, origin: string, isAllowed: (url: string) => boolean): CheckedUrl {
  let url: URL;
  try {
    url = new URL(rawUrl, origin);
  } catch {
    return { ok: false, reason: 'off_site', detail: `Not a URL: ${rawUrl}` };
  }
  // The fragment never changes what the server sends, so drop it to share cache entries.
  url.hash = '';

  if (url.origin !== origin) return { ok: false, reason: 'off_site', detail: url.href };
  if (BLOCKED_PATH.test(url.pathname)) {
    return { ok: false, reason: 'blocked_path', detail: url.pathname };
  }
  if (!isAllowed(url.href)) return { ok: false, reason: 'robots_disallowed', detail: url.href };

  return { ok: true, url: url.href };
}

// Enough text for a model to understand a page without filling its context.
const MAX_TEXT_CHARS = 20_000;
const MAX_LINKS = 300;
// Below these, the HTML is probably a shell that JavaScript fills in later.
const MIN_TEXT_CHARS = 500;
const MIN_LINKS = 5;

// Turns a page's HTML into what an agent reads: its title, readable text and links.
function parsePage(html: string, pageUrl: string, origin: string) {
  const $ = cheerio.load(html);
  // Code and decoration carry no meaning for a shopper.
  $('script, style, noscript, svg, template, iframe').remove();

  const title = $('title').first().text().trim();

  // Same-store links only, without duplicates or checkout and account pages, which we never fetch.
  const links = new Map<string, string>();
  $('a[href]').each((_, element) => {
    if (links.size >= MAX_LINKS) return false;
    let url: URL;
    try {
      url = new URL($(element).attr('href') ?? '', pageUrl);
    } catch {
      return;
    }
    url.hash = '';
    if (url.origin !== origin || BLOCKED_PATH.test(url.pathname)) return;

    const text = (
      $(element).text() ||
      $(element).attr('aria-label') ||
      $(element).attr('title') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    // Keep the first link text found, unless it was empty (e.g. an image link).
    if (!links.get(url.href)) links.set(url.href, text);
  });

  // Menus repeat on every page (often twice, desktop and mobile) and would crowd products out of
  // the text. Their links were already collected above, so the agent still sees them.
  $('header, nav, footer').remove();

  const text = convert($.html(), {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'skip' },
    ],
  })
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);

  return {
    title,
    text,
    links: [...links].map(([url, linkText]) => ({ url, text: linkText })),
    likelyNeedsJs: text.length < MIN_TEXT_CHARS || links.size < MIN_LINKS,
  };
}

// One fetcher per scan: the page count, cache and request timing belong to that scan only.
export function createFetchPage({
  origin,
  isAllowed,
  crawlDelaySeconds = null,
  maxPages = DEFAULT_MAX_PAGES,
  minDelaySeconds = DEFAULT_MIN_DELAY_SECONDS,
  fetchFn = fetch,
}: FetchPageOptions) {
  const delayMs = Math.max(crawlDelaySeconds ?? 0, minDelaySeconds) * 1000;
  let pagesFetched = 0;
  let lastRequestAt: number | null = null;
  // Keyed by URL; holds both successes and refusals so a URL is never fetched twice.
  const cache = new Map<string, FetchedPage>();

  const remember = (url: string, page: FetchedPage) => {
    cache.set(url, page);
    return page;
  };

  return async (rawUrl: string): Promise<FetchedPage> => {
    // Same site, not a checkout or account page, allowed by robots.txt.
    const checked = checkUrl(rawUrl, origin, isAllowed);
    if (!checked.ok) return checked;

    // A page seen before is returned as it was, without using the budget again.
    const cached = cache.get(checked.url);
    if (cached) return cached;

    if (pagesFetched >= maxPages) {
      return { ok: false, reason: 'budget_exhausted', detail: `${maxPages} pages` };
    }

    // Claim the page and a request slot before waiting. This runs without a pause, so calls made
    // at the same time (an agent asking for several pages at once) still queue up one delay apart
    // and cannot go over the budget together.
    pagesFetched += 1;
    const now = Date.now();
    const startAt = lastRequestAt === null ? now : Math.max(now, lastRequestAt + delayMs);
    lastRequestAt = startAt;
    await sleep(startAt - now);

    // A plain GET as NullCommerceBot. Redirects are followed, then checked below.
    let response: Response;
    try {
      response = await fetchFn(checked.url, {
        headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
    } catch {
      return remember(checked.url, { ok: false, reason: 'unreachable', detail: checked.url });
    }

    // A redirect can land on a login page or another site, so the final URL passes the same
    // checks. The body of a refused page is never read.
    const final = checkUrl(response.url || checked.url, origin, isAllowed);
    if (!final.ok) {
      await response.body?.cancel();
      return remember(checked.url, final);
    }

    if (!response.ok) {
      return remember(checked.url, {
        ok: false,
        reason: 'http_error',
        detail: `${response.status} ${checked.url}`,
      });
    }

    // Only HTML pages are read; images, PDFs and feeds are skipped.
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html')) {
      return remember(checked.url, {
        ok: false,
        reason: 'not_html',
        detail: contentType || 'no content type',
      });
    }

    const page: FetchedPage = {
      ok: true,
      url: final.url,
      ...parsePage(await response.text(), final.url, origin),
    };

    // Saved under both the asked-for and the final URL, so a link to either is not fetched again.
    cache.set(final.url, page);
    return remember(checked.url, page);
  };
}

export type FetchPage = ReturnType<typeof createFetchPage>;
