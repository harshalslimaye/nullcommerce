import { Hono } from 'hono';
import { health } from './routes/health';
import { createScansRoute } from './routes/scans';
import type { ScanService } from './services/scans';

export const createApp = (scanService: ScanService) => {
  const prefix = '/rest/v01';
  const app = new Hono();

  app.route(`${prefix}/health`, health).route(`${prefix}/scans`, createScansRoute(scanService));

  return app;
};

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = ReturnType<typeof createApp>;
