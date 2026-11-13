import type { Availability, ShopperAgent } from '@nullcommerce/ai';
import type { BrowserProvider } from '@nullcommerce/sandbox';
import { describe, expect, test } from 'vitest';
import {
  createVisitRunner,
  type SavedEntry,
  VisitError,
  type VisitJob,
  type VisitRunnerOptions,
} from '../../src/lib/visit-runner';

const origin = 'https://coins.example';

const job: VisitJob = {
  origin,
  description: 'You are Neha.',
  device: 'mobile',
  country: 'IN',
  postalCode: '411001',
  limits: { maxPages: 10, maxProductsOpened: 5 },
};

const allowed: Availability = {
  allowed: true,
  isAllowed: () => true,
  crawlDelaySeconds: 3,
  sitemaps: [],
};

// A runner whose browser, store check and shopper are fakes that record what happened.
function setup(options: Partial<VisitRunnerOptions> & { shopper?: ShopperAgent } = {}) {
  const events: string[] = [];
  const opened: Record<string, unknown>[] = [];
  const provider: BrowserProvider = async () => {
    events.push('sandbox started');
    return {
      browser: {} as never,
      close: async () => {
        events.push('sandbox closed');
      },
    };
  };
  const openBrowser = (async (settings: Record<string, unknown>) => {
    opened.push(settings);
    return {
      screenshot: (id: string) =>
        id === 'shot-1' ? { id, image: Buffer.from('jpeg bytes') } : null,
      close: async () => {
        events.push('browser closed');
      },
    };
  }) as unknown as VisitRunnerOptions['openBrowser'];
  const shopper: ShopperAgent = async (visit) => {
    await visit.record([
      {
        message: {
          role: 'persona',
          type: 'content_issue',
          text: 'It says 10 kg.',
          url: `${origin}/products/coin`,
          data: { fixable: true },
        },
        screenshots: [{ id: 'shot-1', caption: 'Silver coin' }],
      },
    ]);
    return { outcome: 'not_buying', pagesLoaded: 3, productsOpened: 1 };
  };
  const run = createVisitRunner({
    provider,
    shopper,
    openBrowser,
    checkStore: async () => allowed,
    ...options,
  });
  return { run, events, opened };
}

describe('createVisitRunner', () => {
  test('runs the shopper on a guarded browser and saves screenshots with their images', async () => {
    const { run, events, opened } = setup();
    const saved: SavedEntry[] = [];

    const result = await run(job, async (entries) => {
      saved.push(...entries);
    });

    expect(result.outcome).toBe('not_buying');
    expect(saved[0]?.screenshots).toEqual([
      { caption: 'Silver coin', image: Buffer.from('jpeg bytes') },
    ]);
    expect(opened[0]).toMatchObject({
      origin,
      device: 'mobile',
      country: 'IN',
      postalCode: '411001',
      limits: job.limits,
    });
    expect(events).toEqual(['sandbox started', 'browser closed', 'sandbox closed']);
  });

  test('refuses a store whose robots.txt now blocks us, before starting a browser', async () => {
    const { run, events } = setup({
      checkStore: async () => ({
        allowed: false,
        errorKind: 'robots_disallowed',
        errorMessage: 'Blocked.',
      }),
    });

    await expect(run(job, async () => undefined)).rejects.toMatchObject({
      kind: 'robots_disallowed',
    });
    expect(events).toEqual([]);
  });

  test('closes the browser and sandbox when the shopper fails', async () => {
    const { run, events } = setup({
      shopper: async () => {
        throw new Error('model down');
      },
    });

    await expect(run(job, async () => undefined)).rejects.toThrow('model down');
    expect(events).toEqual(['sandbox started', 'browser closed', 'sandbox closed']);
  });

  test('says when no browser could be started', async () => {
    const { run } = setup({
      provider: async () => {
        throw new Error('quota');
      },
    });

    const error = await run(job, async () => undefined).catch((caught) => caught);
    expect(error).toBeInstanceOf(VisitError);
    expect(error).toMatchObject({ kind: 'browser_unavailable' });
  });
});
