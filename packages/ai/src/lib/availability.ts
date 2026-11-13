// Decides whether a store's robots.txt lets us scan it, before any page is fetched. This is plain
// code on purpose: the hard rule to respect robots.txt must never depend on a model's judgement.
import { botUserAgent, botUserAgentToken } from '@nullcommerce/shared';
import robotsParser from 'robots-parser';

// The token stores use in robots.txt to allow or block us. Sent on every request.
export const USER_AGENT_TOKEN = botUserAgentToken;
export const USER_AGENT = botUserAgent;

// A store that blocks any of these AI crawlers is treated as blocking us too, unless its
// robots.txt names NullCommerceBot directly.
export const AI_CRAWLER_TOKENS = [
  'GPTBot',
  'ChatGPT-User',
  'ClaudeBot',
  'anthropic-ai',
  'CCBot',
  'Google-Extended',
  'PerplexityBot',
  'Bytespider',
] as const;

const ROBOTS_TIMEOUT_MS = 10_000;

export type Availability =
  | {
      allowed: true;
      // Whether robots.txt lets us fetch this URL. Checked again before every fetch.
      isAllowed: (url: string) => boolean;
      crawlDelaySeconds: number | null;
      sitemaps: string[];
    }
  | {
      allowed: false;
      errorKind: 'robots_disallowed' | 'unreachable';
      errorMessage: string;
    };

// Used when the store has no robots.txt.
const allowEverything: Availability = {
  allowed: true,
  isAllowed: () => true,
  crawlDelaySeconds: null,
  sitemaps: [],
};

// True when robots.txt has a `User-agent: NullCommerceBot` line, i.e. the store made a decision
// about us specifically.
const namesUs = (robotsTxt: string) =>
  new RegExp(`^\\s*user-agent\\s*:\\s*${USER_AGENT_TOKEN}\\s*$`, 'im').test(robotsTxt);

// Follows RFC 9309: a missing robots.txt (any 4xx) allows everything; a server error or no
// response means we cannot tell, so we do not crawl.
export async function checkAvailability(
  origin: string,
  fetchFn: typeof fetch = fetch,
): Promise<Availability> {
  const robotsUrl = `${origin}/robots.txt`;

  // Fetch robots.txt as NullCommerceBot. A timeout or network error means the store is down or
  // not responding, so we stop.
  let response: Response;
  try {
    response = await fetchFn(robotsUrl, {
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(ROBOTS_TIMEOUT_MS),
    });
  } catch {
    return {
      allowed: false,
      errorKind: 'unreachable',
      errorMessage: `Could not reach ${robotsUrl}.`,
    };
  }

  // A server error hides the rules, so we treat the store as off limits rather than guess.
  if (response.status >= 500) {
    return {
      allowed: false,
      errorKind: 'unreachable',
      errorMessage: `${robotsUrl} returned ${response.status}, so the store's crawling rules are unknown.`,
    };
  }
  // Any 4xx (usually 404) means the store has no robots.txt, so nothing is disallowed.
  if (!response.ok) return allowEverything;

  // Parse the rules once; checks below are against the home page, since a store that blocks it
  // has blocked the scan.
  const robotsTxt = await response.text();
  const robots = robotsParser(robotsUrl, robotsTxt);
  const home = `${origin}/`;

  // Uses the group naming NullCommerceBot if there is one, otherwise the `*` group.
  if (robots.isDisallowed(home, USER_AGENT_TOKEN)) {
    return {
      allowed: false,
      errorKind: 'robots_disallowed',
      errorMessage: `The store's robots.txt blocks ${USER_AGENT_TOKEN}. Allow it to run a scan.`,
    };
  }

  // Blocking AI crawlers shows the store's intent, so we honour it unless the store has allowed
  // us by name.
  if (!namesUs(robotsTxt)) {
    const blockedCrawler = AI_CRAWLER_TOKENS.find((token) => robots.isDisallowed(home, token));
    if (blockedCrawler) {
      return {
        allowed: false,
        errorKind: 'robots_disallowed',
        errorMessage: `The store's robots.txt blocks AI crawlers such as ${blockedCrawler}. Allow ${USER_AGENT_TOKEN} to run a scan.`,
      };
    }
  }

  // Allowed. Return what the crawler needs: a per-URL check for later fetches, the delay the store
  // asks for between requests, and its sitemaps.
  return {
    allowed: true,
    // The parser returns undefined for other hosts, which counts as not allowed.
    isAllowed: (url) => robots.isAllowed(url, USER_AGENT_TOKEN) === true,
    crawlDelaySeconds: robots.getCrawlDelay(USER_AGENT_TOKEN) ?? null,
    sitemaps: robots.getSitemaps(),
  };
}
