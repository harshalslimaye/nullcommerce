// Works out the address a store really lives at. Merchants type "houseofem5.com" or
// "http://jaipur.watch", while the store answers at "https://www.houseofem5.com". Every later check
// (robots.txt, same-site pages) needs the real one.
import { USER_AGENT } from './availability';

const TIMEOUT_MS = 10_000;

export type ResolvedOrigin =
  | { ok: true; origin: string }
  | { ok: false; errorKind: 'unreachable' | 'redirected_elsewhere'; errorMessage: string };

// The same site when only a leading "www." differs; the scheme may change too (http to https).
const sameSite = (a: URL, b: URL) =>
  a.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, '');

// Follows the homepage's redirects once. Lands on the same site: that origin. Lands on another
// domain (e.g. snitch.co.in to snitch.com): an error, since the merchant should scan that address
// and prove they own it.
export async function resolveOrigin(
  origin: string,
  fetchFn: typeof fetch = fetch,
): Promise<ResolvedOrigin> {
  let response: Response;
  try {
    response = await fetchFn(`${origin}/`, {
      headers: { 'user-agent': USER_AGENT, accept: 'text/html' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, errorKind: 'unreachable', errorMessage: `Could not reach ${origin}.` };
  }
  // Only where it ended up matters, not the page itself.
  await response.body?.cancel();

  const start = new URL(origin);
  const end = new URL(response.url || origin);
  if (!sameSite(start, end)) {
    return {
      ok: false,
      errorKind: 'redirected_elsewhere',
      errorMessage: `${origin} redirects to ${end.origin}. Scan that address instead.`,
    };
  }

  return { ok: true, origin: end.origin };
}
