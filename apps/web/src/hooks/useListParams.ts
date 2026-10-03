'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';

/**
 * List filters and the page number live in the URL, so a filtered list can be
 * bookmarked or shared. Changing a filter returns to page 1.
 */
export function useListParams<K extends string>(keys: readonly K[]) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const params = useMemo(() => {
    const values = Object.fromEntries(keys.map((key) => [key, searchParams.get(key) ?? undefined]));
    return { ...values, page: Number(searchParams.get('page') ?? 1) || 1 } as Record<
      K,
      string | undefined
    > & {
      page: number;
    };
  }, [keys, searchParams]);

  const update = useCallback(
    (patch: Partial<Record<K | 'page', string | number | undefined>>) => {
      const next = new URLSearchParams(searchParams.toString());
      if (!('page' in patch)) next.delete('page');
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === '' || (key === 'page' && value === 1))
          next.delete(key);
        else next.set(key, String(value));
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
    },
    [pathname, router, searchParams],
  );

  return { params, update };
}
