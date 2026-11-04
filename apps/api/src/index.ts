import { createXaiConfig } from '@nullcommerce/ai';
import { createDb } from '@nullcommerce/db';
import { createApp } from './app';
import { createAgentRunner } from './lib/run';
import { createLocations } from './services/locations';
import { createPaymentMethods } from './services/payment-methods';
import { createReviews } from './services/reviews';
import { createScan } from './services/scans';
import { createTemplates } from './services/templates';

const db = createDb(process.env.DATABASE_URL ?? '');

// The agents run only when an xAI key is set, so the API still starts without one.
const efforts = ['none', 'low', 'medium', 'high', 'xhigh'] as const;
const effort = efforts.find((value) => value === process.env.AI_EFFORTS);
const runAgents = process.env.AI_TOKEN
  ? createAgentRunner(
      createXaiConfig({
        apiKey: process.env.AI_TOKEN,
        model: process.env.AI_MODEL ?? '',
        effort,
      }),
    )
  : undefined;

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: createApp({
    locations: createLocations(db),
    paymentMethods: createPaymentMethods(db),
    reviews: createReviews(db),
    scans: createScan(db, { runAgents }),
    templates: createTemplates(db),
  }).fetch,
};
