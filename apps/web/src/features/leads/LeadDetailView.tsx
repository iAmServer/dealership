'use client';

import type { LeadListItem } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { LEAD_STATUS_TONE, personName, vehicleName } from '@/lib/format';
import { LeadActions } from './LeadActions';
import { LeadActivityList } from './LeadActivityList';
import { LeadClosingPanel } from './LeadClosingPanel';

export function LeadDetailView({ id }: { id: string }) {
  const t = useTranslations('Leads');
  const tCommon = useTranslations('Common');
  const tStatus = useTranslations('Enums.LeadStatus');
  const tSource = useTranslations('Enums.LeadSource');
  const format = useFormat();
  const query = useApiQuery<LeadListItem>(`/leads/${encodeURIComponent(id)}`);
  const canManage = useCan('leads:manage');

  return (
    <QueryState query={query}>
      {(l) => (
        <>
          <PageHeader title={personName(l.customer)}>
            <Link href="/leads">{tCommon('backToList')}</Link>
          </PageHeader>
          <section className={uiStyles.card}>
            <DetailList
              items={[
                [
                  t('status'),
                  <Badge key="status" tone={LEAD_STATUS_TONE[l.status]}>
                    {tStatus(l.status)}
                  </Badge>,
                ],
                [t('source'), tSource(l.source)],
                [
                  t('customer'),
                  <Link key="customer" href={`/customers/${l.customer.id}`}>
                    {personName(l.customer)}
                  </Link>,
                ],
                [
                  t('vehicle'),
                  l.vehicle ? (
                    <Link key="vehicle" href={`/vehicles/${l.vehicle.id}`}>
                      {vehicleName(l.vehicle)}
                    </Link>
                  ) : (
                    '—'
                  ),
                ],
                [t('assignedTo'), l.assignedUser ? personName(l.assignedUser) : t('unassigned')],
                [t('created'), format.dateTime(l.createdAt)],
                [t('notes'), l.notes ?? '—'],
              ]}
            />
          </section>
          <LeadClosingPanel leadId={l.id} />
          {canManage && <LeadActions lead={l} />}
          <LeadActivityList leadId={l.id} />
        </>
      )}
    </QueryState>
  );
}
