import type { CreateScanRequest } from '@nullcommerce/shared';
import { createApp } from '../../src/app';
import type { LocationService } from '../../src/services/locations';
import type { MessagesService } from '../../src/services/messages';
import type { PaymentMethodService } from '../../src/services/payment-methods';
import type { PersonaService } from '../../src/services/personas';
import type { ReviewService } from '../../src/services/reviews';
import type { ScanService } from '../../src/services/scans';
import type { TemplateService } from '../../src/services/templates';
import type { VisitService } from '../../src/services/visits';

// A service that echoes the request back as a saved scan, so route tests need no database.
export const stubScanId = '00000000-0000-0000-0000-000000000000';

const stubScan = (request: CreateScanRequest) => ({
  id: stubScanId,
  userId: null,
  canonicalUrl: new URL(request.url).origin,
  name: null,
  description: null,
  status: 'loading' as const,
  profile: null,
  profiledAt: null,
  shopperAudience: null,
  errorKind: null,
  errorMessage: null,
  failedAt: null,
  createdAt: new Date('2026-11-12T10:00:00Z'),
  shoppers: { total: 0, ready: 0, failed: 0, loading: 0 },
  visits: { queued: 0, running: 0, finished: 0, failed: 0 },
});

export const stubScanService: ScanService = {
  async get(id: string) {
    return id === stubScanId ? stubScan({ url: 'https://example-watches.in' }) : null;
  },

  async list() {
    return [stubScan({ url: 'https://example-watches.in' })];
  },

  async create(request: CreateScanRequest) {
    return stubScan(request);
  },
};

// A service that returns no templates, so route tests need no database.
export const stubTemplateService: TemplateService = {
  async list() {
    return [];
  },

  async pick() {
    return { templates: [], audience: null, widened: [] };
  },

  async byIds() {
    return [];
  },
};

// A service that returns no reviews, so route tests need no database.
export const stubReviewService: ReviewService = {
  async list() {
    return [];
  },

  async pick() {
    return [];
  },
};

// A service that returns no locations, so route tests need no database.
export const stubLocationService: LocationService = {
  async list() {
    return [];
  },

  async forCountry() {
    return [];
  },
};

// A service that returns no payment methods, so route tests need no database.
export const stubPaymentMethodService: PaymentMethodService = {
  async list() {
    return [];
  },

  async forCountry() {
    return { basis: 'none', methods: [] };
  },
};

// A service with no scans or personas, so route tests need no database.
export const stubPersonaService: PersonaService = {
  async create() {
    return { ok: false, error: 'not_found' };
  },

  async listForScan() {
    return null;
  },

  async get() {
    return null;
  },
};

// A service with no messages or screenshots, so route tests need no database.
export const stubMessagesService: MessagesService = {
  async listForPersona() {
    return null;
  },

  async screenshotFile() {
    return null;
  },
};

// A service that queues nothing for the stub scan and finds no other scan, so route tests need no
// database.
export const stubVisitService: VisitService = {
  async start(scanId: string) {
    return scanId === stubScanId
      ? { ok: true as const, queued: 0 }
      : { ok: false as const, error: 'not_found' as const };
  },
};

export const stubServices = {
  locations: stubLocationService,
  messages: stubMessagesService,
  paymentMethods: stubPaymentMethodService,
  personas: stubPersonaService,
  reviews: stubReviewService,
  scans: stubScanService,
  templates: stubTemplateService,
  visits: stubVisitService,
};

export const stubApp = () => createApp(stubServices);
