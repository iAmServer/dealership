'use client';

import type { Page, ServiceRequestListItem, ServiceRequestStatus } from '@dealership/types';
import { useTranslations } from 'next-intl';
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
import { personName, SERVICE_REQUEST_STATUS_TONE, vehicleName } from '@/lib/format';

const FILTERS = ['status'] as const;
export const SERVICE_STATUSES: ServiceRequestStatus[] = [
  'OPEN',
  'IN_PROGRESS',
  'AWAITING_CUSTOMER',
  'COMPLETED',
  'CANCELLED',
];

export function useServiceColumns(): Column<ServiceRequestListItem>[] {
  const t = useTranslations('Service');
  const tStatus = useTranslations('Enums.ServiceRequestStatus');
  const format = useFormat();
  return [
    { key: 'customer', header: t('customer'), render: (r) => personName(r.customer) },
    {
      key: 'vehicle',
      header: t('vehicle'),
      render: (r) => (r.vehicle ? vehicleName(r.vehicle) : '—'),
    },
    {
      key: 'status',
      header: t('status'),
      render: (r) => (
        <Badge tone={SERVICE_REQUEST_STATUS_TONE[r.status]}>{tStatus(r.status)}</Badge>
      ),
    },
    { key: 'category', header: t('category'), render: (r) => r.category ?? '—' },
    { key: 'description', header: t('description'), render: (r) => r.description },
    { key: 'created', header: t('created'), render: (r) => format.date(r.createdAt) },
  ];
}

export function ServiceRequestsView() {
  const t = useTranslations('Service');
  const tStatus = useTranslations('Enums.ServiceRequestStatus');
  const { params, update } = useListParams(FILTERS);
  const query = useApiQuery<Page<ServiceRequestListItem>>('/service-requests', params);
  const columns = useServiceColumns();

  return (
    <>
      <PageHeader title={t('requests')} />
      <div className={uiStyles.filters}>
        <FilterSelect
          label={t('status')}
          value={params.status}
          options={SERVICE_STATUSES.map((s) => ({ value: s, label: tStatus(s) }))}
          onChange={(status) => update({ status })}
        />
      </div>
      <QueryState query={query}>
        {(page) => (
          <>
            <DataTable columns={columns} rows={page.items} rowHref={(r) => `/service/${r.id}`} />
            <Pagination page={page} onChange={(next) => update({ page: next })} />
          </>
        )}
      </QueryState>
    </>
  );
}
