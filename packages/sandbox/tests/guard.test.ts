import { describe, expect, test } from 'vitest';
import { createGuard } from '../src/guard';

const origin = 'https://store.example';
const guard = createGuard({
  origin,
  isAllowed: (url) => !new URL(url).pathname.startsWith('/private'),
});

const page = (url: string, method = 'GET') => guard({ url, method, isDocument: true });
const asset = (url: string, method = 'GET') => guard({ url, method, isDocument: false });

describe('createGuard', () => {
  test.each([`${origin}/`, `${origin}/products/silver-coin`, `${origin}/search?q=coin`])(
    'opens the store page %s',
    (url) => {
      expect(page(url)).toEqual({ allow: true });
    },
  );

  test.each(['POST', 'PUT', 'PATCH', 'DELETE'])('blocks a %s from anywhere', (method) => {
    expect(asset(`${origin}/api/anything`, method)).toEqual({ allow: false, reason: 'non_get' });
    expect(page(`${origin}/search`, method)).toEqual({ allow: false, reason: 'non_get' });
    expect(asset('https://cdn.example/track', method)).toEqual({ allow: false, reason: 'non_get' });
  });

  test('allows HEAD', () => {
    expect(asset(`${origin}/image.jpg`, 'HEAD')).toEqual({ allow: true });
  });

  test.each([
    '/cart',
    '/cart/add?id=1',
    '/checkout',
    '/checkouts/abc',
    '/account/login',
    '/orders/1',
  ])('blocks the store page %s, even as a GET from a script', (path) => {
    const blocked = { allow: false, reason: 'blocked_path' };

    expect(page(`${origin}${path}`)).toEqual(blocked);
    expect(asset(`${origin}${path}`)).toEqual(blocked);
  });

  test.each([
    'https://checkout.shopify.com/123',
    'https://shop.app/pay',
    'https://checkout.razorpay.com/v1/checkout.js',
    'https://www.paypal.com/sdk/js',
    'https://js.stripe.com/v3',
  ])('blocks the payment host %s', (url) => {
    expect(asset(url)).toEqual({ allow: false, reason: 'payment_host' });
  });

  test('does not mistake a look-alike host for a payment host', () => {
    expect(asset('https://notpaypal.com/logo.png')).toEqual({ allow: true });
  });

  test.each([
    'https://other.example/',
    'https://store.example.evil.test/',
    'http://store.example/',
  ])('never opens a page on another site: %s', (url) => {
    expect(page(url)).toEqual({ allow: false, reason: 'off_site' });
  });

  test('loads images, fonts and scripts from other sites, so pages render', () => {
    expect(asset('https://cdn.example/coin.jpg')).toEqual({ allow: true });
  });

  test('honours robots.txt for pages', () => {
    expect(page(`${origin}/private/sale`)).toEqual({ allow: false, reason: 'robots_disallowed' });
  });

  test.each(['mailto:help@store.example', 'tel:+911234567890', 'whatsapp://send?text=hi'])(
    'never leaves for %s',
    (url) => {
      expect(page(url)).toEqual({ allow: false, reason: 'off_site' });
    },
  );

  test('allows inline images and blank frames', () => {
    expect(asset('data:image/png;base64,AAAA')).toEqual({ allow: true });
    expect(page('about:blank')).toEqual({ allow: true });
  });

  test('blocks what is not a URL', () => {
    expect(page('not a url')).toEqual({ allow: false, reason: 'off_site' });
  });
});
