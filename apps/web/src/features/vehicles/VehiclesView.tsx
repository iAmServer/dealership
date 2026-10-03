'use client';

import type { Page, Vehicle, VehicleCondition, VehicleStatus } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { useListParams } from '@/hooks/useListParams';
import { VEHICLE_STATUS_TONE, vehicleName } from '@/lib/format';

const FILTERS = ['search', 'status', 'condition'] as const;
const STATUSES: VehicleStatus[] = ['AVAILABLE', 'RESERVED', 'IN_TRANSIT', 'SOLD', 'UNAVAILABLE'];
const CONDITIONS: VehicleCondition[] = ['NEW', 'USED', 'CERTIFIED'];

export function VehiclesView() {
  const t = useTranslations('Vehicles');
  const tStatus = useTranslations('Enums.VehicleStatus');
  const tCondition = useTranslations('Enums.VehicleCondition');
  const format = useFormat();
  const { params, update } = useListParams(FILTERS);
  const query = useApiQuery<Page<Vehicle>>('/vehicles', params);

  const columns: Column<Vehicle>[] = [
    { key: 'vehicle', header: t('vehicle'), render: (v) => vehicleName(v) },
    { key: 'stock', header: t('stock'), render: (v) => v.stockNumber ?? '—' },
    { key: 'condition', header: t('condition'), render: (v) => tCondition(v.condition) },
    {
      key: 'status',
      header: t('status'),
      render: (v) => <Badge tone={VEHICLE_STATUS_TONE[v.status]}>{tStatus(v.status)}</Badge>,
    },
    { key: 'price', header: t('price'), render: (v) => format.money(v.price) },
    {
      key: 'mileage',
      header: t('mileage'),
      render: (v) => (v.mileage === undefined ? '—' : t('km', { value: format.number(v.mileage) })),
    },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      <div className={uiStyles.filters}>
        <SearchInput
          value={params.search}
          placeholder={t('searchPlaceholder')}
          onSearch={(search) => update({ search })}
        />
        <FilterSelect
          label={t('status')}
          value={params.status}
          options={STATUSES.map((s) => ({ value: s, label: tStatus(s) }))}
          onChange={(status) => update({ status })}
        />
        <FilterSelect
          label={t('condition')}
          value={params.condition}
          options={CONDITIONS.map((c) => ({ value: c, label: tCondition(c) }))}
          onChange={(condition) => update({ condition })}
        />
      </div>
      <QueryState query={query}>
        {(page) => (
          <>
            <DataTable columns={columns} rows={page.items} rowHref={(v) => `/vehicles/${v.id}`} />
            <Pagination page={page} onChange={(next) => update({ page: next })} />
          </>
        )}
      </QueryState>
    </>
  );
}
