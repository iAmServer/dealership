'use client';

import type { ConversationListItem, ConversationStatus, Page } from '@dealership/types';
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
import { FALLBACK_POLL_MS, useStaffEvents } from '@/hooks/useStaffEvents';
import { CONVERSATION_STATUS_TONE, personName } from '@/lib/format';
import { LiveIndicator } from './LiveIndicator';

const FILTERS = ['status', 'assignedUserId'] as const;
const STATUSES: ConversationStatus[] = ['AWAITING_HUMAN', 'HUMAN_ACTIVE', 'ACTIVE', 'CLOSED'];

/** All conversations, newest activity first; "Needs a person" is the handoff inbox. */
export function ConversationsView() {
  const t = useTranslations('Conversations');
  const tStatus = useTranslations('Enums.ConversationStatus');
  const tAgent = useTranslations('Enums.AgentName');
  const format = useFormat();
  const live = useStaffEvents();
  const { params, update } = useListParams(FILTERS);
  const query = useApiQuery<Page<ConversationListItem>>('/conversations', params, {
    refetchInterval: live ? false : FALLBACK_POLL_MS,
  });

  const columns: Column<ConversationListItem>[] = [
    {
      key: 'customer',
      header: t('customer'),
      render: (c) => (c.customer ? personName(c.customer) : t('visitor')),
    },
    {
      key: 'status',
      header: t('status'),
      render: (c) => <Badge tone={CONVERSATION_STATUS_TONE[c.status]}>{tStatus(c.status)}</Badge>,
    },
    {
      key: 'agent',
      header: t('agent'),
      render: (c) => (c.activeAgent ? tAgent(c.activeAgent) : '—'),
    },
    {
      key: 'assigned',
      header: t('assignedTo'),
      render: (c) => (c.assignedUser ? personName(c.assignedUser) : t('unassigned')),
    },
    { key: 'preview', header: t('preview'), render: (c) => c.preview ?? '—' },
    {
      key: 'activity',
      header: t('lastActivity'),
      render: (c) => format.dateTime(c.lastMessageAt ?? c.createdAt),
    },
  ];

  return (
    <>
      <PageHeader title={t('title')}>
        <LiveIndicator live={live} />
      </PageHeader>
      <div className={uiStyles.filters}>
        <FilterSelect
          label={t('status')}
          value={params.status}
          options={STATUSES.map((s) => ({ value: s, label: tStatus(s) }))}
          onChange={(status) => update({ status })}
        />
        <FilterSelect
          label={t('assigned')}
          value={params.assignedUserId}
          options={[{ value: 'me', label: t('mine') }]}
          onChange={(assignedUserId) => update({ assignedUserId })}
        />
      </div>
      <QueryState query={query}>
        {(page) => (
          <>
            <DataTable
              columns={columns}
              rows={page.items}
              rowHref={(c) => `/conversations/${c.id}`}
            />
            <Pagination page={page} onChange={(next) => update({ page: next })} />
          </>
        )}
      </QueryState>
    </>
  );
}
