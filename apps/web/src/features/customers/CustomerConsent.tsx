'use client';

import type { ConsentStatus, CustomerConsentView, NotificationChannel } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';

const TONE: Record<ConsentStatus | 'NONE', BadgeTone> = {
  EXPRESS: 'positive',
  IMPLIED: 'info',
  REVOKED: 'negative',
  NONE: 'neutral',
};

/** Whether the dealership may text or email this customer (CASL), and staff can record changes. */
export function CustomerConsent({ customerId }: { customerId: string }) {
  const t = useTranslations('Customers');
  const tStatus = useTranslations('Enums.ConsentStatus');
  const tChannel = useTranslations('Enums.NotificationChannel');
  const format = useFormat();
  const path = `/customers/${encodeURIComponent(customerId)}/consent`;
  const query = useApiQuery<CustomerConsentView[]>(path);
  const save = useApiMutation<CustomerConsentView[]>([path]);
  const canManage = useCan('customers:manage');

  const record = (channel: NotificationChannel, status: 'EXPRESS' | 'REVOKED') =>
    save.mutate({ method: 'PUT', path: `${path}/${channel}`, body: { status } });

  return (
    <section className={uiStyles.card} aria-labelledby="consent">
      <h2 id="consent">{t('consentTitle')}</h2>
      <p className={uiStyles.muted}>{t('consentHint')}</p>
      <QueryState query={query}>
        {(rows) => (
          <ul>
            {rows.map((row) => (
              <li key={row.channel} aria-label={tChannel(row.channel)}>
                <strong>{tChannel(row.channel)}</strong>{' '}
                <Badge tone={TONE[row.status]}>{tStatus(row.status)}</Badge>
                {row.expiresAt && ` · ${t('consentExpires', { date: format.date(row.expiresAt) })}`}
                {canManage && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className={uiStyles.secondaryButton}
                      disabled={save.isPending || row.status === 'EXPRESS'}
                      onClick={() => record(row.channel, 'EXPRESS')}
                    >
                      {t('recordConsent')}
                    </button>{' '}
                    <button
                      type="button"
                      className={uiStyles.secondaryButton}
                      disabled={save.isPending || row.status === 'REVOKED'}
                      onClick={() => record(row.channel, 'REVOKED')}
                    >
                      {t('recordOptOut')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
