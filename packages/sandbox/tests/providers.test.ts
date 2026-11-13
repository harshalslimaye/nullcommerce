import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  closeAllBrowsers,
  createDaytonaBrowserProvider,
  createLocalBrowserProvider,
  playwrightVersion,
} from '../src/providers';
import { createShopperBrowser } from '../src/shopper-browser';

describe('playwrightVersion', () => {
  test('matches the playwright-core this package uses', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { dependencies: Record<string, string> };

    expect(manifest.dependencies['playwright-core']).toBe(playwrightVersion);
  });
});

describe('createLocalBrowserProvider', () => {
  test('starts a browser and closes it', async () => {
    const handle = await createLocalBrowserProvider()();

    expect(handle.browser.isConnected()).toBe(true);
    await handle.close();
    expect(handle.browser.isConnected()).toBe(false);
  });
});

describe('closeAllBrowsers', () => {
  test('closes every browser still open, and forgets the ones already closed', async () => {
    const provider = createLocalBrowserProvider();
    const first = await provider();
    const second = await provider();
    const third = await provider();
    await third.close();

    expect(await closeAllBrowsers()).toBe(2);
    expect(first.browser.isConnected()).toBe(false);
    expect(second.browser.isConnected()).toBe(false);
    expect(await closeAllBrowsers()).toBe(0);
  });
});

// Starts a real Daytona sandbox, which costs money and needs the network, so it runs only when asked
// for: `pnpm --filter @nullcommerce/sandbox test:daytona`. It visits Books to Scrape, a site made for
// testing scrapers, never a real store.
describe.skipIf(!process.env.RUN_DAYTONA_TESTS)('createDaytonaBrowserProvider', () => {
  test('runs a guarded phone browser in a sandbox', { timeout: 600_000 }, async () => {
    const apiKey = process.env.DAYTONA_API_KEY ?? '';
    expect(apiKey).not.toBe('');

    const handle = await createDaytonaBrowserProvider({ apiKey, maxVisitMinutes: 10 })();
    try {
      const shopper = await createShopperBrowser({
        browser: handle.browser,
        origin: 'https://books.toscrape.com',
        isAllowed: () => true,
        device: 'mobile',
        country: 'IN',
        postalCode: '411001',
        limits: { maxPages: 5, maxProductsOpened: 5 },
      });

      const home = await shopper.open('/');
      expect(home.ok && home.view.title).toContain('Books to Scrape');
      expect(home.ok && home.view.elements.length).toBeGreaterThan(10);
      if (home.ok)
        expect(shopper.screenshot(home.screenshot.id)?.image.length).toBeGreaterThan(1000);

      expect(await shopper.open('/checkout')).toMatchObject({
        ok: false,
        blockReason: 'blocked_path',
      });
      expect(await shopper.open('https://example.com/')).toMatchObject({ blockReason: 'off_site' });

      await shopper.close();
    } finally {
      await handle.close();
    }
  });
});
