// Pages that create orders, accounts or subscriptions. Never fetched or visited, whatever robots.txt
// says, so a simulated shopper can never get near a transaction. Shared by the scan's page fetcher and
// the shopper's browser guard, so both block the same pages.
const blockedPathPattern =
  /\/(cart|checkouts?|account|accounts|login|logout|signin|sign-in|signup|sign-up|register|subscribe|password|orders?)(\/|$)/i;

// Whether a URL path (e.g. `/cart/add`) is one of those pages. Takes a pathname, not a full URL.
export const isBlockedPath = (pathname: string) => blockedPathPattern.test(pathname);
