import { Hono } from 'hono';
import { health } from './routes/health';
import { createReviewsRoute } from './routes/reviews';
import { createScansRoute } from './routes/scans';
import { createTemplatesRoute } from './routes/templates';
import type { ReviewService } from './services/reviews';
import type { ScanService } from './services/scans';
import type { TemplateService } from './services/templates';

export type Services = {
  reviews: ReviewService;
  scans: ScanService;
  templates: TemplateService;
};

export const createApp = (services: Services) => {
  const prefix = '/rest/v01';
  const app = new Hono();

  app
    .route(`${prefix}/health`, health)
    .route(`${prefix}/reviews`, createReviewsRoute(services.reviews))
    .route(`${prefix}/scans`, createScansRoute(services.scans))
    .route(`${prefix}/templates`, createTemplatesRoute(services.templates));

  return app;
};

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = ReturnType<typeof createApp>;
