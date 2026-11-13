import { queryOptions } from '@tanstack/react-query';
import {
  getScan,
  getShopper,
  listMessages,
  listPaymentMethods,
  listScans,
  listShoppers,
  type Scan,
  type Shopper,
} from './api';

// Polls while any store is being read or its shoppers written, so progress shows without a reload.
export const scansQuery = queryOptions({
  queryKey: ['scans'],
  queryFn: listScans,
  refetchInterval: (query) =>
    query.state.data?.some((scan) => scan.status === 'loading' || scan.shoppers.loading > 0)
      ? 5000
      : false,
});

const isBusy = (scan: Scan | null | undefined) =>
  scan ? scan.status === 'loading' || scan.shoppers.loading > 0 : false;

// One scan, polled while its store is read or its shoppers written.
export const scanQuery = (id: string) =>
  queryOptions({
    queryKey: ['scans', id],
    queryFn: () => getScan(id),
    refetchInterval: (query) => (isBusy(query.state.data) ? 3000 : false),
  });

// A scan's shoppers, polled while any is still being written.
export const shoppersQuery = (scanId: string) =>
  queryOptions({
    queryKey: ['scans', scanId, 'shoppers'],
    queryFn: () => listShoppers(scanId),
    refetchInterval: (query) =>
      query.state.data?.some((shopper) => shopper.status === 'loading') ? 3000 : false,
  });

// A visit is live while it waits for a browser or the shopper browses.
export const isVisitLive = (shopper: Shopper | null | undefined) =>
  shopper?.visitStatus === 'queued' || shopper?.visitStatus === 'running';

// One shopper, polled while their visit is live.
export const shopperQuery = (id: string) =>
  queryOptions({
    queryKey: ['shoppers', id],
    queryFn: () => getShopper(id),
    refetchInterval: (query) => (isVisitLive(query.state.data) ? 3000 : false),
  });

// A shopper's messages. `live` polls for new ones while the visit runs.
export const messagesQuery = (personaId: string, live = false) =>
  queryOptions({
    queryKey: ['shoppers', personaId, 'messages'],
    queryFn: () => listMessages(personaId),
    refetchInterval: live ? 3000 : false,
  });

// Payment method names rarely change, so they are loaded once per visit.
export const paymentMethodsQuery = (country: string) =>
  queryOptions({
    queryKey: ['payment-methods', country],
    queryFn: () => listPaymentMethods(country),
    staleTime: Number.POSITIVE_INFINITY,
  });
