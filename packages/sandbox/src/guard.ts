// Decides, for every request the shopper's browser makes, whether it may go out. This is where "never
// transact" is enforced: it runs in our own process on every request, including those a page's own
// scripts make, so neither the model nor the store can get around it.
import { type BlockReason, isBlockedPath } from '@nullcommerce/shared';

export type GuardRequest = {
  url: string;
  method: string;
  // A page or frame being loaded, rather than an image, script or API call.
  isDocument: boolean;
};

export type GuardDecision = { allow: true } | { allow: false; reason: BlockReason };

export type GuardOptions = {
  // The store being visited, e.g. https://example-watches.in. Pages elsewhere are never opened.
  origin: string;
  // From checkAvailability, so robots.txt is honoured for every page the shopper opens.
  isAllowed: (url: string) => boolean;
};

// Hosts that take payments or run checkouts for stores. Blocked outright, whatever the request, as a
// second line behind the method and path rules. Each also blocks its subdomains.
export const paymentHosts = [
  'checkout.shopify.com',
  'pay.shopify.com',
  'shop.app',
  'checkout.razorpay.com',
  'api.razorpay.com',
  'securegw.paytm.in',
  'secure.paytmpayments.com',
  'checkout.stripe.com',
  'js.stripe.com',
  'paypal.com',
  'secure.payu.in',
  'api.cashfree.com',
  'sdk.cashfree.com',
  'mercury.phonepe.com',
  'pay.google.com',
  'gokwik.co',
] as const;

const isPaymentHost = (hostname: string) =>
  paymentHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));

const allow: GuardDecision = { allow: true };
const block = (reason: BlockReason): GuardDecision => ({ allow: false, reason });

export function createGuard({ origin, isAllowed }: GuardOptions) {
  const storeOrigin = new URL(origin).origin;

  return ({ url: rawUrl, method, isDocument }: GuardRequest): GuardDecision => {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return block('off_site');
    }

    const web = url.protocol === 'http:' || url.protocol === 'https:';
    if (!web) {
      // Inline images and blank frames are fine; leaving for mailto:, tel: or an app link is not.
      return isDocument && rawUrl !== 'about:blank' ? block('off_site') : allow;
    }

    // Anything that is not a read: add to cart, sign-up, newsletter, checkout, even from scripts.
    if (method !== 'GET' && method !== 'HEAD') return block('non_get');
    if (isPaymentHost(url.hostname)) return block('payment_host');

    const sameStore = url.origin === storeOrigin;
    if (sameStore && isBlockedPath(url.pathname)) return block('blocked_path');

    if (isDocument) {
      if (!sameStore) return block('off_site');
      if (!isAllowed(url.href)) return block('robots_disallowed');
    }

    // Images, fonts, scripts and reads from the store or a CDN, so pages render.
    return allow;
  };
}

export type Guard = ReturnType<typeof createGuard>;
