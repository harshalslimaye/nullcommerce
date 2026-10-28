import { createDb } from '@nullcommerce/db';
import { createApp } from './app';
import { createScan } from './services/scans';

const db = createDb(process.env.DATABASE_URL ?? '');

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: createApp(createScan(db)).fetch,
};
