import { serve } from '@hono/node-server';
import { createModelConfig, createPersonaWriterAgent, createShopperAgent } from '@nullcommerce/ai';
import { createDb } from '@nullcommerce/db';
import {
  closeAllBrowsers,
  createDaytonaBrowserProvider,
  createLocalBrowserProvider,
  deleteLeftoverSandboxes,
} from '@nullcommerce/sandbox';
import { createApp } from './app';
import { failInterruptedRuns } from './lib/recover';
import { createAgentRunner } from './lib/run';
import { closeBrowsersOnExit } from './lib/shutdown';
import { createVisitRunner } from './lib/visit-runner';
import { createLocations } from './services/locations';
import { createMessages } from './services/messages';
import { createPaymentMethods } from './services/payment-methods';
import { createPersonas } from './services/personas';
import { createReviews } from './services/reviews';
import { createScan } from './services/scans';
import { createTemplates } from './services/templates';
import { createVisits } from './services/visits';

const db = createDb(process.env.DATABASE_URL ?? '');

// The agents and persona writer run only when a model key is set, so the API still starts without one.
const efforts = ['none', 'low', 'medium', 'high', 'xhigh'] as const;
const effort = efforts.find((value) => value === process.env.AI_EFFORTS);
const modelConfig = process.env.AI_TOKEN
  ? createModelConfig({
      provider: process.env.AI_PROVIDER,
      apiKey: process.env.AI_TOKEN,
      model: process.env.AI_MODEL ?? '',
      effort,
    })
  : undefined;
const runAgents = modelConfig ? createAgentRunner(modelConfig) : undefined;
const writePersona = modelConfig ? createPersonaWriterAgent({ modelConfig }) : undefined;

// A shopper's browser runs in its own Daytona sandbox when a key is set, otherwise in Chromium here
// (needs `pnpm --filter @nullcommerce/sandbox install-browser`).
const maxVisitMinutes = Number(process.env.MAX_VISIT_MINUTES) || 20;
const browserProvider = process.env.DAYTONA_API_KEY
  ? createDaytonaBrowserProvider({
      apiKey: process.env.DAYTONA_API_KEY,
      maxVisitMinutes: maxVisitMinutes + 5,
    })
  : createLocalBrowserProvider();
const runVisit = modelConfig
  ? createVisitRunner({ provider: browserProvider, shopper: createShopperAgent({ modelConfig }) })
  : undefined;

// Runs left loading by the last shutdown can never finish.
const interrupted = await failInterruptedRuns(db);
if (interrupted.scans || interrupted.personas || interrupted.visits) {
  console.warn(
    `Marked ${interrupted.scans} scans, ${interrupted.personas} shoppers and ${interrupted.visits} visits as interrupted`,
  );
}
// Their sandboxes would otherwise hold the account's CPU and memory until they idle out.
if (process.env.DAYTONA_API_KEY) {
  const deleted = await deleteLeftoverSandboxes({ apiKey: process.env.DAYTONA_API_KEY }).catch(
    (error) => {
      console.error('Could not delete leftover Daytona sandboxes', error);
      return 0;
    },
  );
  if (deleted) console.warn(`Deleted ${deleted} leftover Daytona sandboxes`);
}
// And when this process stops, its own are closed before it goes.
closeBrowsersOnExit({ closeAll: closeAllBrowsers });

const screenshotsDir = process.env.SCREENSHOTS_DIR || undefined;

const locations = createLocations(db);
const paymentMethods = createPaymentMethods(db);
const reviews = createReviews(db);
const templates = createTemplates(db);

const app = createApp({
  locations,
  // Screenshots are files on this machine for now; where they go in production is still open.
  messages: createMessages(db, { screenshotsDir }),
  paymentMethods,
  personas: createPersonas(db, { locations, paymentMethods, reviews, templates, writePersona }),
  reviews,
  scans: createScan(db, { runAgents }),
  templates,
  visits: createVisits(db, {
    runVisit,
    screenshotsDir,
    // No store's ownership can be verified yet, so production runs no visit until it can.
    requireVerifiedStore: process.env.NODE_ENV === 'production',
    maxConcurrentVisits: Number(process.env.MAX_CONCURRENT_VISITS) || 2,
    maxVisitMinutes,
  }),
});

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, (info) => {
  process.stdout.write(`API listening on http://localhost:${info.port}\n`);
});
