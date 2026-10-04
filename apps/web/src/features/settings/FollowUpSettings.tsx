'use client';

import type { FollowUpRuleView, NotificationListItem } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { FollowUpRuleForm } from './FollowUpRuleForm';

const STATUS_TONE: Record<NotificationListItem['status'], BadgeTone> = {
  QUEUED: 'info',
  SENT: 'positive',
  BLOCKED: 'warning',
  FAILED: 'negative',
};

/** Follow-up rules (Stage 9.2) and the messages that went out, or were held back and why. */
export function FollowUpSettings() {
  const t = useTranslations('Settings');
  const tStatus = useTranslations('Enums.NotificationStatus');
  const tReason = useTranslations('Enums.NotificationBlockReason');
  const tChannel = useTranslations('Enums.NotificationChannel');
  const format = useFormat();
  const rules = useApiQuery<FollowUpRuleView[]>('/follow-ups/rules');
  const messages = useApiQuery<NotificationListItem[]>('/notifications');

  const columns: Column<NotificationListItem>[] = [
    { key: 'date', header: t('messageDate'), render: (m) => format.dateTime(m.createdAt) },
    { key: 'customer', header: t('messageCustomer'), render: (m) => m.customerName ?? '—' },
    { key: 'purpose', header: t('messagePurpose'), render: (m) => m.purpose },
    { key: 'channel', header: t('channel'), render: (m) => tChannel(m.channel) },
    {
      key: 'status',
      header: t('messageStatus'),
      render: (m) => (
        <>
          <Badge tone={STATUS_TONE[m.status]}>{tStatus(m.status)}</Badge>
          {m.blockReason && ` ${tReason(m.blockReason)}`}
        </>
      ),
    },
  ];

  return (
    <>
      <section className={uiStyles.card} aria-labelledby="follow-ups">
        <h2 id="follow-ups">{t('followUpsTitle')}</h2>
        <p className={uiStyles.muted}>{t('followUpsHint')}</p>
        <QueryState query={rules}>
          {(list) => list.map((rule) => <FollowUpRuleForm key={rule.trigger} rule={rule} />)}
        </QueryState>
      </section>
      <section className={uiStyles.card} aria-labelledby="recent-messages">
        <h2 id="recent-messages">{t('recentMessages')}</h2>
        <QueryState query={messages}>
          {(list) =>
            list.length ? (
              <DataTable columns={columns} rows={list} />
            ) : (
              <p className={uiStyles.muted}>{t('noMessages')}</p>
            )
          }
        </QueryState>
      </section>
    </>
  );
}
