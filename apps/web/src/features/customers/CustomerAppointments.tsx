'use client';

import type { AppointmentListItem, CustomerDetail, Page } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { BookAppointmentForm } from '@/features/appointments/BookAppointmentForm';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { APPOINTMENT_STATUS_TONE, vehicleName } from '@/lib/format';

export function CustomerAppointments({ customer }: { customer: CustomerDetail }) {
  const t = useTranslations('Customers');
  const tAppointments = useTranslations('Appointments');
  const tType = useTranslations('Enums.AppointmentType');
  const tStatus = useTranslations('Enums.AppointmentStatus');
  const format = useFormat();
  const canBookTestDrives = useCan('test_drives:create');
  const canManage = useCan('appointments:manage');
  const canBook = canBookTestDrives || canManage;
  const query = useApiQuery<Page<AppointmentListItem>>('/appointments', {
    customerId: customer.id,
    pageSize: 20,
  });

  const columns: Column<AppointmentListItem>[] = [
    { key: 'when', header: tAppointments('when'), render: (a) => format.dateTime(a.startsAt) },
    { key: 'type', header: tAppointments('type'), render: (a) => tType(a.type) },
    {
      key: 'status',
      header: tAppointments('status'),
      render: (a) => <Badge tone={APPOINTMENT_STATUS_TONE[a.status]}>{tStatus(a.status)}</Badge>,
    },
    {
      key: 'vehicle',
      header: tAppointments('vehicle'),
      render: (a) => (a.vehicle ? vehicleName(a.vehicle) : '—'),
    },
  ];

  return (
    <section className={uiStyles.card}>
      <h2>{t('appointments')}</h2>
      <QueryState query={query}>
        {(page) =>
          page.items.length ? (
            <DataTable
              columns={columns}
              rows={page.items}
              rowHref={(a) => `/appointments/${a.id}`}
            />
          ) : (
            <p className={uiStyles.muted}>{t('noAppointments')}</p>
          )
        }
      </QueryState>
      {canBook && (
        <details>
          <summary>{t('bookAppointment')}</summary>
          <BookAppointmentForm customer={customer} />
        </details>
      )}
    </section>
  );
}
