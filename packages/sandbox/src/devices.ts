// The browser settings for a simulated shopper's device and country. The browser emulates the device
// (screen, user agent, touch), so the device is never only a label in a prompt.
import { botUserAgent, type DeviceType } from '@nullcommerce/shared';
import { type BrowserContextOptions, devices } from 'playwright-core';

// One phone and one desktop, as Playwright describes them.
const deviceProfiles = {
  mobile: devices['Pixel 7'],
  desktop: devices['Desktop Chrome'],
} as const;

// Locale and time zone per supported country. A country is added here when it is added to personas.
// A Map, because country codes are upper case, which the naming lint rejects as object keys.
const countrySettings = new Map([['IN', { locale: 'en-IN', timezoneId: 'Asia/Kolkata' }]]);

export function contextOptions(device: DeviceType, country: string): BrowserContextOptions {
  const settings = countrySettings.get(country);
  if (!settings) throw new RangeError(`No browser settings for country '${country}'`);

  const { defaultBrowserType: _, userAgent, ...profile } = deviceProfiles[device];

  return {
    ...profile,
    ...settings,
    // The device's own user agent, plus ours, so the store can tell it is a simulated shopper.
    userAgent: `${userAgent} ${botUserAgent}`,
    // A service worker's requests would get past the guard, and downloads are never needed.
    serviceWorkers: 'block',
    acceptDownloads: false,
    // No location, notifications, camera or other permission is ever granted.
    permissions: [],
  };
}
