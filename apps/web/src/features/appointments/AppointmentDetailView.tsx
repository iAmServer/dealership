'use client';

import type { AppointmentListItem } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { APPOINTMENT_STATUS_TONE, personName, vehicleName } from '@/lib/format';
import { AppointmentActions } from './AppointmentActions';

export function AppointmentDetailView({ id }: { id: string }) {
  const t = useTranslations('Appointments');
  const tCommon = useTranslations('Common');
  const tType = useTranslations('Enums.AppointmentType');
  const tStatus = useTranslations('Enums.AppointmentStatus');
  const format = useFormat();
  const query = useApiQuery<AppointmentListItem>(`/appointments/${encodeURIComponent(id)}`);

  return (
    <QueryState query={query}>
      {(a) => (
        <>
          <PageHeader title={`${tType(a.type)} · ${format.dateTime(a.startsAt)}`}>
            <Link href="/appointments">{tCommon('backToList')}</Link>
          </PageHeader>
          <section className={uiStyles.card}>
            <DetailList
              items={[
                [
                  t('status'),
                  <Badge key="status" tone={APPOINTMENT_STATUS_TONE[a.status]}>
                    {tStatus(a.status)}
                  </Badge>,
                ],
                [t('starts'), format.dateTime(a.startsAt)],
                [t('ends'), format.dateTime(a.endsAt)],
                [
                  t('customer'),
                  <Link key="customer" href={`/customers/${a.customer.id}`}>
                    {personName(a.customer)}
                  </Link>,
                ],
                [t('vehicle'), a.vehicle ? vehicleName(a.vehicle) : '—'],
                [t('assignedTo'), a.assignedUser ? personName(a.assignedUser) : '—'],
                [t('notes'), a.notes ?? '—'],
              ]}
            />
          </section>
          <AppointmentActions appointment={a} />
        </>
      )}
    </QueryState>
  );
}
