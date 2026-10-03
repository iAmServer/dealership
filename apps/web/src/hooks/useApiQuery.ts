'use client';

import { useQuery } from '@tanstack/react-query';
import { apiGet, type QueryParams } from '@/lib/api-client';

export interface ApiQueryOptions<T> {
  enabled?: boolean;
  /** Milliseconds between refetches, or a function of the latest data (`false` stops polling). */
  refetchInterval?: number | false | ((data: T | undefined) => number | false);
}

export function useApiQuery<T>(
  path: string,
  params?: QueryParams,
  options: ApiQueryOptions<T> = {},
) {
  const { refetchInterval } = options;
  return useQuery({
    queryKey: [path, params],
    queryFn: () => apiGet<T>(path, params),
    enabled: options.enabled ?? true,
    refetchInterval:
      typeof refetchInterval === 'function'
        ? (query) => refetchInterval(query.state.data)
        : refetchInterval,
  });
}
