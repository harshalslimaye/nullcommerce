import type { AppType } from '@nullcommerce/api';
import type { AudienceFilters } from '@nullcommerce/shared';
import { hc, type InferResponseType } from 'hono/client';

// Same origin: Vite proxies /rest to the API in development.
export const api = hc<AppType>('/').rest.v01;

export type Scan = InferResponseType<typeof api.scans.$get, 200>[number];
export type Shopper = InferResponseType<(typeof api.scans)[':id']['personas']['$get'], 200>[number];
export type Message = InferResponseType<
  (typeof api.personas)[':id']['messages']['$get'],
  200
>[number];
export type PaymentMethod = InferResponseType<(typeof api)['payment-methods']['$get'], 200>[number];

export async function listScans(): Promise<Scan[]> {
  const res = await api.scans.$get();
  if (!res.ok) throw new Error(`Could not load scans (${res.status})`);
  return res.json();
}

// Null when no scan has this id.
export async function getScan(id: string): Promise<Scan | null> {
  const res = await api.scans[':id'].$get({ param: { id } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not load this scan (${res.status})`);
  return res.json();
}

// Thrown when the API refuses a scan; `code` is its error, e.g. `invalid_request`.
export class StartScanError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

// Starts reading a store. The scan comes back loading, or already failed when the store can't be
// reached or doesn't allow us.
export async function startScan(url: string): Promise<Scan> {
  const res = await api.scans.$post({ json: { url } });
  if (res.ok) return res.json();
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new StartScanError(body?.error ?? `http_${res.status}`);
}

// Null when no scan has this id.
export async function listShoppers(scanId: string): Promise<Shopper[] | null> {
  const res = await api.scans[':id'].personas.$get({ param: { id: scanId } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not load the shoppers (${res.status})`);
  return res.json();
}

// Null when no persona has this id.
export async function getShopper(id: string): Promise<Shopper | null> {
  const res = await api.personas[':id'].$get({ param: { id } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not load this shopper (${res.status})`);
  return res.json();
}

// A shopper's story of their visit, in order. Null when no persona has this id.
export async function listMessages(personaId: string): Promise<Message[] | null> {
  const res = await api.personas[':id'].messages.$get({ param: { id: personaId } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not load this visit (${res.status})`);
  return res.json();
}

// Where a screenshot's image is served.
export const screenshotUrl = (id: string) => `/rest/v01/screenshots/${id}`;

// The payment methods shoppers in a country may prefer, for their names.
export async function listPaymentMethods(country: string): Promise<PaymentMethod[]> {
  const res = await api['payment-methods'].$get({
    // biome-ignore lint/style/useNamingConvention: OData's own parameter name
    query: { $filter: `country eq '${country}'` },
  });
  if (!res.ok) throw new Error(`Could not load payment methods (${res.status})`);
  return res.json();
}

// Thrown when the API refuses to create shoppers; `code` is its error, e.g. `country_required`.
export class CreateShoppersError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

// Creates `count` shoppers for a scan (the API's default when left out), drawn from `audience`
// (the scan's suggestion when left out), or writes its failed ones again when it already has them,
// ignoring `count` and `audience`.
export async function createShoppers(
  scanId: string,
  {
    country,
    count,
    audience,
  }: { country?: string; count?: number; audience?: AudienceFilters } = {},
): Promise<void> {
  // The route parses its own body, so the typed client takes it as a plain request body.
  const res = await api.scans[':id'].personas.$post(
    { param: { id: scanId } },
    {
      init: {
        body: JSON.stringify({ country, count, audience }),
        headers: { 'content-type': 'application/json' },
      },
    },
  );
  if (res.ok) return;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new CreateShoppersError(body?.error ?? `http_${res.status}`);
}

// Thrown when the API refuses to start visits; `code` is its error, e.g. `no_shoppers`.
export class StartVisitsError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

// Sends the scan's ready shoppers through the store, or sends failed visits again. Returns how many
// visits were queued.
export async function startVisits(scanId: string): Promise<number> {
  const res = await api.scans[':id'].visits.$post({ param: { id: scanId } });
  if (res.ok) return (await res.json()).queued;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new StartVisitsError(body?.error ?? `http_${res.status}`);
}
