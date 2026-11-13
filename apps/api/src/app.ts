import { Hono } from 'hono';
import { health } from './routes/health';
import { createLocationsRoute } from './routes/locations';
import { createPersonaMessagesRoute, createScreenshotsRoute } from './routes/messages';
import { createPaymentMethodsRoute } from './routes/payment-methods';
import { createPersonasRoute, createScanPersonasRoute } from './routes/personas';
import { createReviewsRoute } from './routes/reviews';
import { createScansRoute } from './routes/scans';
import { createTemplatesRoute } from './routes/templates';
import { createScanVisitsRoute } from './routes/visits';
import type { LocationService } from './services/locations';
import type { MessagesService } from './services/messages';
import type { PaymentMethodService } from './services/payment-methods';
import type { PersonaService } from './services/personas';
import type { ReviewService } from './services/reviews';
import type { ScanService } from './services/scans';
import type { TemplateService } from './services/templates';
import type { VisitService } from './services/visits';

export type Services = {
  locations: LocationService;
  messages: MessagesService;
  paymentMethods: PaymentMethodService;
  personas: PersonaService;
  reviews: ReviewService;
  scans: ScanService;
  templates: TemplateService;
  visits: VisitService;
};

export const createApp = (services: Services) => {
  const prefix = '/rest/v01';
  // Returned as one chain: Hono's typed client reads the routes from this expression's type.
  return new Hono()
    .route(`${prefix}/health`, health)
    .route(`${prefix}/locations`, createLocationsRoute(services.locations))
    .route(`${prefix}/payment-methods`, createPaymentMethodsRoute(services.paymentMethods))
    .route(`${prefix}/personas`, createPersonasRoute(services.personas))
    .route(`${prefix}/personas/:id/messages`, createPersonaMessagesRoute(services.messages))
    .route(`${prefix}/reviews`, createReviewsRoute(services.reviews))
    .route(`${prefix}/scans`, createScansRoute(services.scans))
    .route(`${prefix}/scans/:id/personas`, createScanPersonasRoute(services.personas))
    .route(`${prefix}/scans/:id/visits`, createScanVisitsRoute(services.visits))
    .route(`${prefix}/screenshots`, createScreenshotsRoute(services.messages))
    .route(`${prefix}/templates`, createTemplatesRoute(services.templates));
};

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = ReturnType<typeof createApp>;
