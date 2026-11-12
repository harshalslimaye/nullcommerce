import type { AppType } from '@nullcommerce/api';
import { hc, type InferResponseType } from 'hono/client';

// Same origin: Vite proxies /rest to the API in development.
export const api = hc<AppType>('/').rest.v01;

export type Scan = InferResponseType<typeof api.scans.$get, 200>[number];

export async function listScans(): Promise<Scan[]> {
  const res = await api.scans.$get();
  if (!res.ok) throw new Error(`Could not load scans (${res.status})`);
  return res.json();
}
