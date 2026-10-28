import type { CreateScanRequest } from '@nullcommerce/shared';
import { createApp } from '../../src/app';
import type { ScanService } from '../../src/services/scans';

// A service that echoes the request back as a saved scan, so route tests need no database.
export const stubScanService: ScanService = {
  async create(request: CreateScanRequest) {
    return {
      id: '00000000-0000-0000-0000-000000000000',
      userId: null,
      canonicalUrl: new URL(request.url).origin,
      name: null,
      description: null,
      status: 'loading',
      profile: null,
      profiledAt: null,
      errorKind: null,
      errorMessage: null,
      failedAt: null,
    };
  },
};

export const stubApp = () => createApp(stubScanService);
