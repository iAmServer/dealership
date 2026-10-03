'use client';

import { useQuery } from '@tanstack/react-query';
import { apiGet, type QueryParams } from '@/lib/api-client';

export function useApiQuery<T>(
  path: string,
  params?: QueryParams,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: [path, params],
    queryFn: () => apiGet<T>(path, params),
    enabled: options.enabled ?? true,
  });
}
