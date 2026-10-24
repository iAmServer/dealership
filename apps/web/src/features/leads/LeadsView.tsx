'use client';

import type { LeadListItem, LeadSource, LeadStatus, Page } from '@dealership/types';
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
import { LEAD_STATUS_TONE, personName, vehicleName } from '@/lib/format';

const FILTERS = ['status', 'source'] as const;
const STATUSES: LeadStatus[] = [
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'APPOINTMENT_SET',
  'DEAL_AGREED',
  'WON',
  'LOST',
];
const SOURCES: LeadSource[] = [
  'WEB_CHAT',
  'WEBSITE_FORM',
  'PHONE',
  'WALK_IN',
  'REFERRAL',
  'SMS',
  'VOICE',
  'OTHER',
];

export function LeadsView() {
  const t = useTranslations('Leads');
  const tStatus = useTranslations('Enums.LeadStatus');
  const tSource = useTranslations('Enums.LeadSource');
  const format = useFormat();
  const { params, update } = useListParams(FILTERS);
  const query = useApiQuery<Page<LeadListItem>>('/leads', params);

  const columns: Column<LeadListItem>[] = [
    { key: 'customer', header: t('customer'), render: (l) => personName(l.customer) },
    {
      key: 'vehicle',
      header: t('vehicle'),
      render: (l) => (l.vehicle ? vehicleName(l.vehicle) : '—'),
    },
    {
      key: 'status',
      header: t('status'),
      render: (l) => <Badge tone={LEAD_STATUS_TONE[l.status]}>{tStatus(l.status)}</Badge>,
    },
    { key: 'source', header: t('source'), render: (l) => tSource(l.source) },
    {
      key: 'assigned',
      header: t('assignedTo'),
      render: (l) => (l.assignedUser ? personName(l.assignedUser) : t('unassigned')),
    },
    { key: 'created', header: t('created'), render: (l) => format.date(l.createdAt) },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      <div className={uiStyles.filters}>
        <FilterSelect
          label={t('status')}
          value={params.status}
          options={STATUSES.map((s) => ({ value: s, label: tStatus(s) }))}
          onChange={(status) => update({ status })}
        />
        <FilterSelect
          label={t('source')}
          value={params.source}
          options={SOURCES.map((s) => ({ value: s, label: tSource(s) }))}
          onChange={(source) => update({ source })}
        />
      </div>
      <QueryState query={query}>
        {(page) => (
          <>
            <DataTable columns={columns} rows={page.items} rowHref={(l) => `/leads/${l.id}`} />
            <Pagination page={page} onChange={(next) => update({ page: next })} />
          </>
        )}
      </QueryState>
    </>
  );
}
