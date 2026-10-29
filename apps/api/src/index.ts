import { createDb } from '@nullcommerce/db';
import { createAgentRunner } from './agents/run';
import { createApp } from './app';
import { createXaiConfig } from './lib/xai';
import { createScan } from './services/scans';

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
  fetch: createApp(createScan(db, undefined, runAgents)).fetch,
};
