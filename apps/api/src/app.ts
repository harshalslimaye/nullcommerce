import { Hono } from 'hono';
import { health } from './routes/health';
import { createLocationsRoute } from './routes/locations';
import { createPaymentMethodsRoute } from './routes/payment-methods';
import { createReviewsRoute } from './routes/reviews';
import { createScansRoute } from './routes/scans';
import { createTemplatesRoute } from './routes/templates';
import type { LocationService } from './services/locations';
import type { PaymentMethodService } from './services/payment-methods';
import type { ReviewService } from './services/reviews';
import type { ScanService } from './services/scans';
import type { TemplateService } from './services/templates';

export type Services = {
  locations: LocationService;
  paymentMethods: PaymentMethodService;
  reviews: ReviewService;
  scans: ScanService;
  templates: TemplateService;
};

export const createApp = (services: Services) => {
  const prefix = '/rest/v01';
  const app = new Hono();

  app
    .route(`${prefix}/health`, health)
    .route(`${prefix}/locations`, createLocationsRoute(services.locations))
    .route(`${prefix}/payment-methods`, createPaymentMethodsRoute(services.paymentMethods))
    .route(`${prefix}/reviews`, createReviewsRoute(services.reviews))
    .route(`${prefix}/scans`, createScansRoute(services.scans))
    .route(`${prefix}/templates`, createTemplatesRoute(services.templates));

  return app;
};

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = ReturnType<typeof createApp>;
