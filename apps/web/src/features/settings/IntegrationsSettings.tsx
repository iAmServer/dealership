'use client';

import { INTEGRATION_SIDES } from '@dealership/config';
import type { IntegrationsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { IntegrationSideForm } from './IntegrationSideForm';
import { LeadDeliveryForm } from './LeadDeliveryForm';

/** Settings → Integrations (Stage 11.1): the dealership's CRM, inventory and DMS, picked separately. */
export function IntegrationsSettings() {
  const t = useTranslations('Settings');
  const query = useApiQuery<IntegrationsResponse>('/integrations');
  return (
    <section className={uiStyles.card} aria-labelledby="integrations">
      <h2 id="integrations">{t('integrationsTitle')}</h2>
      <p className={uiStyles.muted}>{t('integrationsHint')}</p>
      <QueryState query={query}>
        {(data) => (
          <>
            {INTEGRATION_SIDES.map((side) => (
              <IntegrationSideForm
                key={`${side}-${data.connections[side].provider}`}
                side={side}
                connection={data.connections[side]}
                providers={data.providers}
              />
            ))}
            <LeadDeliveryForm adfEmail={data.leadDelivery.adfEmail} />
          </>
        )}
      </QueryState>
    </section>
  );
}
