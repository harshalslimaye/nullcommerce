import { describe, expect, test } from 'vitest';
import { isBlockedPath } from '../../src/lib/blocked-path';

describe('isBlockedPath', () => {
  test.each([
    '/cart',
    '/cart/add',
    '/cart/add.js',
    '/checkout',
    '/checkouts/abc',
    '/account/login',
    '/login',
    '/sign-up',
    '/register',
    '/subscribe',
    '/password',
    '/orders/123',
    '/en-in/Cart',
  ])('blocks %s', (pathname) => {
    expect(isBlockedPath(pathname)).toBe(true);
  });

  test.each([
    '/',
    '/products/cart-wheel',
    '/collections/carts-and-trolleys',
    '/pages/accounting',
    '/cart.js',
  ])('allows %s', (pathname) => {
    expect(isBlockedPath(pathname)).toBe(false);
  });
});
