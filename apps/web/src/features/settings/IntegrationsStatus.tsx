'use client';

import type { IntegrationStatus } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';

/** Read-only: the Keyloop switch stays off until Phase 10's gate is met. */
export function IntegrationsStatus() {
  const t = useTranslations('Settings');
  const query = useApiQuery<IntegrationStatus>('/integrations/status');
  return (
    <section className={uiStyles.card}>
      <h2>{t('integrationsTitle')}</h2>
      <QueryState query={query}>
        {(status) => (
          <DetailList
            items={[
              [t('integrationProvider'), t(`provider${status.provider}`)],
              [
                t('keyloop'),
                <Badge key="k" tone={status.keyloopEnabled ? 'positive' : 'neutral'}>
                  {status.keyloopEnabled ? t('keyloopOn') : t('keyloopOff')}
                </Badge>,
              ],
            ]}
          />
        )}
      </QueryState>
    </section>
  );
}
