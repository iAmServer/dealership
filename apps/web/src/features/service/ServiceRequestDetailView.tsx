'use client';

import { SERVICE_REQUEST_TRANSITIONS } from '@dealership/config';
import type { ServiceRequestListItem } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { personName, SERVICE_REQUEST_STATUS_TONE, vehicleName } from '@/lib/format';

export function ServiceRequestDetailView({ id }: { id: string }) {
  const t = useTranslations('Service');
  const tCommon = useTranslations('Common');
  const tStatus = useTranslations('Enums.ServiceRequestStatus');
  const format = useFormat();
  const path = `/service-requests/${encodeURIComponent(id)}`;
  const query = useApiQuery<ServiceRequestListItem>(path);
  const canManage = useCan('service:manage');
  const update = useApiMutation(['/service-requests']);

  return (
    <QueryState query={query}>
      {(r) => {
        const next = SERVICE_REQUEST_TRANSITIONS[r.status];
        return (
          <>
            <PageHeader title={r.category ?? t('title')}>
              <Link href="/service">{tCommon('backToList')}</Link>
            </PageHeader>
            <section className={uiStyles.card}>
              <DetailList
                items={[
                  [
                    t('status'),
                    <Badge key="s" tone={SERVICE_REQUEST_STATUS_TONE[r.status]}>
                      {tStatus(r.status)}
                    </Badge>,
                  ],
                  [
                    t('customer'),
                    <Link key="c" href={`/customers/${r.customer.id}`}>
                      {personName(r.customer)}
                    </Link>,
                  ],
                  [t('vehicle'), r.vehicle ? vehicleName(r.vehicle) : '—'],
                  [t('description'), r.description],
                  [t('created'), format.dateTime(r.createdAt)],
                  [t('updated'), format.dateTime(r.updatedAt)],
                ]}
              />
              {r.symptoms && (
                <>
                  <h3>{t('symptoms')}</h3>
                  <pre className={uiStyles.small}>{JSON.stringify(r.symptoms, null, 2)}</pre>
                </>
              )}
            </section>
            {canManage && (
              <section className={uiStyles.card}>
                <h2>{t('actions')}</h2>
                {next.length ? (
                  <label className={uiStyles.field}>
                    <span>{t('changeStatus')}</span>
                    <select
                      value=""
                      onChange={(e) =>
                        e.target.value &&
                        update.mutate({ method: 'PATCH', path, body: { status: e.target.value } })
                      }
                    >
                      <option value="">—</option>
                      {next.map((status) => (
                        <option key={status} value={status}>
                          {tStatus(status)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className={uiStyles.muted}>{t('final')}</p>
                )}
                {update.isError && <ErrorMessage error={update.error} />}
              </section>
            )}
          </>
        );
      }}
    </QueryState>
  );
}
