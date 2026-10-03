'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiSend, type MutationMethod } from '@/lib/api-client';

export interface ApiWrite {
  method: MutationMethod;
  path: string;
  /** JSON-serializable, or FormData for uploads. */
  body?: unknown;
}

/**
 * Writes to the API. On success it refetches every query whose path starts with
 * one of `invalidates` (e.g. `/knowledge` refreshes lists and detail pages).
 */
export function useApiMutation<TResult = void>(invalidates: string[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: ApiWrite) => apiSend<TResult>(method, path, body),
    // Not awaited: the caller's onSuccess (e.g. navigating away) shouldn't wait for refetches.
    onSuccess: () =>
      void queryClient.invalidateQueries({
        predicate: ({ queryKey: [key] }) =>
          typeof key === 'string' && invalidates.some((prefix) => key.startsWith(prefix)),
      }),
  });
}
