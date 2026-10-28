import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { Db } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import { createScan } from '../../src/services/scans';

let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(() => resetTestDb(db));

afterAll(() => db.$client.end());

describe('createScan().create', () => {
  test('saves a new scan as loading with nothing else filled in', async () => {
    const scan = await createScan(db).create({ url: 'https://example-watches.in' });

    expect(scan).toMatchObject({
      canonicalUrl: 'https://example-watches.in',
      status: 'loading',
      userId: null,
      name: null,
      description: null,
      profile: null,
      profiledAt: null,
      errorKind: null,
      errorMessage: null,
      failedAt: null,
    });
  });

  test('scans only the origin of the address', async () => {
    const scan = await createScan(db).create({ url: 'HTTPS://Example-Watches.in/shop?x=1' });

    expect(scan.canonicalUrl).toBe('https://example-watches.in');
  });

  test('saves another scan when the address has been scanned before', async () => {
    const service = createScan(db);
    const first = await service.create({ url: 'https://example-watches.in' });
    const second = await service.create({ url: 'https://example-watches.in/products' });

    expect(second.id).not.toBe(first.id);
    expect(second.canonicalUrl).toBe(first.canonicalUrl);
  });
});

describe('createScan().list', () => {
  test('returns no scans when none have been saved', async () => {
    expect(await createScan(db).list()).toEqual([]);
  });

  test('returns every saved scan, including repeat scans of one address', async () => {
    const service = createScan(db);
    const first = await service.create({ url: 'https://example-watches.in' });
    const second = await service.create({ url: 'https://example-watches.in' });

    const ids = (await service.list()).map((scan) => scan.id);

    expect(ids.sort()).toEqual([first.id, second.id].sort());
  });
});
