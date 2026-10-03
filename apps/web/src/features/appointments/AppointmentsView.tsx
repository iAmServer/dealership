'use client';

import type {
  AppointmentListItem,
  AppointmentStatus,
  AppointmentType,
  Page,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { useListParams } from '@/hooks/useListParams';
import { APPOINTMENT_STATUS_TONE, personName, vehicleName } from '@/lib/format';

const FILTERS = ['when', 'type', 'status'] as const;
const TYPES: AppointmentType[] = ['TEST_DRIVE', 'SALES_VISIT', 'SERVICE'];
const STATUSES: AppointmentStatus[] = [
  'SCHEDULED',
  'CONFIRMED',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
];

export function AppointmentsView() {
  const t = useTranslations('Appointments');
  const tType = useTranslations('Enums.AppointmentType');
  const tStatus = useTranslations('Enums.AppointmentStatus');
  const format = useFormat();
  const { params, update } = useListParams(FILTERS);
  // Fixed per visit so "upcoming" and "past" keep a stable query key.
  const now = useMemo(() => new Date().toISOString(), []);
  const { when, ...filters } = params;
  const range = when === 'upcoming' ? { from: now } : when === 'past' ? { to: now } : {};
  const query = useApiQuery<Page<AppointmentListItem>>('/appointments', { ...filters, ...range });

  const columns: Column<AppointmentListItem>[] = [
    { key: 'starts', header: t('starts'), render: (a) => format.dateTime(a.startsAt) },
    { key: 'type', header: t('type'), render: (a) => tType(a.type) },
    { key: 'customer', header: t('customer'), render: (a) => personName(a.customer) },
    {
      key: 'vehicle',
      header: t('vehicle'),
      render: (a) => (a.vehicle ? vehicleName(a.vehicle) : '—'),
    },
    {
      key: 'status',
      header: t('status'),
      render: (a) => <Badge tone={APPOINTMENT_STATUS_TONE[a.status]}>{tStatus(a.status)}</Badge>,
    },
    {
      key: 'assigned',
      header: t('assignedTo'),
      render: (a) => (a.assignedUser ? personName(a.assignedUser) : '—'),
    },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      <div className={uiStyles.filters}>
        <FilterSelect
          label={t('when')}
          value={when}
          options={[
            { value: 'upcoming', label: t('upcoming') },
            { value: 'past', label: t('past') },
          ]}
          onChange={(value) => update({ when: value })}
        />
        <FilterSelect
          label={t('type')}
          value={params.type}
          options={TYPES.map((v) => ({ value: v, label: tType(v) }))}
          onChange={(type) => update({ type })}
        />
        <FilterSelect
          label={t('status')}
          value={params.status}
          options={STATUSES.map((v) => ({ value: v, label: tStatus(v) }))}
          onChange={(status) => update({ status })}
        />
      </div>
      <QueryState query={query}>
        {(page) => (
          <>
            <DataTable
              columns={columns}
              rows={page.items}
              rowHref={(a) => `/appointments/${a.id}`}
            />
            <Pagination page={page} onChange={(next) => update({ page: next })} />
          </>
        )}
      </QueryState>
    </>
  );
}
