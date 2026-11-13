import { serve } from '@hono/node-server';
import { createModelConfig, createPersonaWriterAgent } from '@nullcommerce/ai';
import { createDb } from '@nullcommerce/db';
import { createApp } from './app';
import { failInterruptedRuns } from './lib/recover';
import { createAgentRunner } from './lib/run';
import { createLocations } from './services/locations';
import { createMessages } from './services/messages';
import { createPaymentMethods } from './services/payment-methods';
import { createPersonas } from './services/personas';
import { createReviews } from './services/reviews';
import { createScan } from './services/scans';
import { createTemplates } from './services/templates';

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

// Runs left loading by the last shutdown can never finish.
const interrupted = await failInterruptedRuns(db);
if (interrupted.scans || interrupted.personas) {
  console.warn(
    `Marked ${interrupted.scans} scans and ${interrupted.personas} shoppers as interrupted`,
  );
}

const locations = createLocations(db);
const paymentMethods = createPaymentMethods(db);
const reviews = createReviews(db);
const templates = createTemplates(db);

const app = createApp({
  locations,
  // Screenshots are files on this machine for now; where they go in production is still open.
  messages: createMessages(db, { screenshotsDir: process.env.SCREENSHOTS_DIR || undefined }),
  paymentMethods,
  personas: createPersonas(db, { locations, paymentMethods, reviews, templates, writePersona }),
  reviews,
  scans: createScan(db, { runAgents }),
  templates,
});

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, (info) => {
  process.stdout.write(`API listening on http://localhost:${info.port}\n`);
});
