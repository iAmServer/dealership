'use client';

import type { AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import { useApiQuery } from '@/hooks/useApiQuery';
import { AISettingsForm } from './AISettingsForm';

export function SettingsView() {
  const t = useTranslations('Settings');
  const query = useApiQuery<AISettingsResponse>('/ai/settings');
  return (
    <>
      <PageHeader title={t('title')} />
      <QueryState query={query}>{(data) => <AISettingsForm data={data} />}</QueryState>
    </>
  );
}
