// Runs one simulated shopper's visit end to end: checks the store's robots.txt, starts a browser
// (a Daytona sandbox, or Chromium here), puts the shopper's browser with its guard on it, runs the
// shopper agent, and always closes the browser. It saves nothing itself: each step's messages, with
// their screenshot images, go to `save`.
import {
  type Availability,
  checkAvailability,
  type ShopperAgent,
  type ShopperVisitResult,
} from '@nullcommerce/ai';
import { type BrowserProvider, createShopperBrowser } from '@nullcommerce/sandbox';
import type { DeviceType, Message } from '@nullcommerce/shared';
import { createStoreTurns, type StoreTurns } from './store-turns';

// Why a visit could not run, as the visit's error kind and message. Raw errors are never saved.
export class VisitError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
    this.name = 'VisitError';
  }
}

export type VisitJob = {
  origin: string;
  // The persona's description, which becomes the shopper's system prompt.
  description: string;
  device: DeviceType;
  country: string;
  postalCode: string;
  limits: { maxPages: number; maxProductsOpened: number };
};

export type SavedScreenshot = { caption: string; image: Buffer };
export type SavedEntry = { message: Message; screenshots: SavedScreenshot[] };
export type SaveEntries = (entries: SavedEntry[]) => Promise<void>;

export type RunVisit = (
  job: VisitJob,
  save: SaveEntries,
  abortSignal?: AbortSignal,
) => Promise<ShopperVisitResult>;

export type VisitRunnerOptions = {
  provider: BrowserProvider;
  shopper: ShopperAgent;
  // Shared by every visit, so all of a store's shoppers wait their turn together.
  storeTurns?: StoreTurns;
  // The least time between two page loads to one store, whatever its robots.txt says.
  minDelaySeconds?: number;
  checkStore?: (origin: string) => Promise<Availability>;
  openBrowser?: typeof createShopperBrowser;
};

const ignore = () => undefined;

export function createVisitRunner({
  provider,
  shopper,
  storeTurns = createStoreTurns(),
  minDelaySeconds = 1,
  checkStore = checkAvailability,
  openBrowser = createShopperBrowser,
}: VisitRunnerOptions): RunVisit {
  return async (job, save, abortSignal) => {
    // robots.txt is read again for every visit: a store may have changed its mind since the scan.
    const availability = await checkStore(job.origin);
    if (!availability.allowed)
      throw new VisitError(availability.errorKind, availability.errorMessage);

    const handle = await provider().catch(() => {
      throw new VisitError(
        'browser_unavailable',
        'A browser for this shopper could not be started.',
      );
    });
    let browser: Awaited<ReturnType<typeof openBrowser>> | undefined;
    try {
      const gapMs = Math.max(availability.crawlDelaySeconds ?? 0, minDelaySeconds) * 1000;
      browser = await openBrowser({
        browser: handle.browser,
        origin: job.origin,
        isAllowed: availability.isAllowed,
        device: job.device,
        country: job.country,
        postalCode: job.postalCode,
        limits: job.limits,
        waitTurn: storeTurns(job.origin, gapMs),
      });
      const open = browser;

      return await shopper({
        browser: open,
        origin: job.origin,
        description: job.description,
        limits: job.limits,
        abortSignal,
        // The agent names screenshots by id; their images stay in the browser until saved here.
        record: (entries) =>
          save(
            entries.map(({ message, screenshots }) => ({
              message,
              screenshots: screenshots.flatMap(({ id, caption }) => {
                const shot = open.screenshot(id);
                return shot ? [{ caption, image: shot.image }] : [];
              }),
            })),
          ),
      });
    } finally {
      await browser?.close().catch(ignore);
      await handle.close();
    }
  };
}
