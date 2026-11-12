import { queryOptions } from '@tanstack/react-query';
import { listScans } from './api';

// Polls while any store is being read or its shoppers written, so progress shows without a reload.
export const scansQuery = queryOptions({
  queryKey: ['scans'],
  queryFn: listScans,
  refetchInterval: (query) =>
    query.state.data?.some((scan) => scan.status === 'loading' || scan.shoppers.loading > 0)
      ? 5000
      : false,
});
