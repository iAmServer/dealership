'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

async function fetchHealth(): Promise<{ status: string }> {
  const response = await fetch('/api/health');
  if (!response.ok) throw new Error(`Health check failed: ${response.status}`);
  return response.json() as Promise<{ status: string }>;
}

export function ApiStatus() {
  const t = useTranslations('Home');
  const { data, isPending, isError } = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
  });

  const label = isPending
    ? t('apiChecking')
    : isError || data.status !== 'ok'
      ? t('apiDown')
      : t('apiOk');
  return (
    <p>
      {t('apiStatus')}: <strong>{label}</strong>
    </p>
  );
}
