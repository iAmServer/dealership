'use client';

import type { AIRunListItem, AnalyticsOverview, Page } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { RUN_STATUS_TONE } from '@/features/ai-activity/AIActivityView';
import { DailyTable } from '@/features/ai-activity/DailyTable';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import styles from './dashboard.module.scss';

const REFRESH_MS = 30_000;

/** SPEC §32 home: handoffs waiting, live conversations, the last 7 days and recent AI runs. */
export function HomeMetrics() {
  const t = useTranslations('Dashboard');
  const tStatus = useTranslations('Enums.AIRunStatus');
  const tAgent = useTranslations('Enums.AgentName');
  const tAI = useTranslations('AIActivity');
  const format = useFormat();
  const overview = useApiQuery<AnalyticsOverview>(
    '/analytics/overview',
    { days: 7 },
    { refetchInterval: REFRESH_MS },
  );
  const runs = useApiQuery<Page<AIRunListItem>>('/ai/runs', { pageSize: 5 });
  const runColumns: Column<AIRunListItem>[] = [
    { key: 'started', header: tAI('started'), render: (r) => format.dateTime(r.startedAt) },
    {
      key: 'status',
      header: tAI('status'),
      render: (r) => <Badge tone={RUN_STATUS_TONE[r.status]}>{tStatus(r.status)}</Badge>,
    },
    { key: 'agent', header: tAI('agent'), render: (r) => tAgent(r.agent) },
  ];

  return (
    <>
      <QueryState query={overview}>
        {({ current, daily }) => (
          <>
            <div className={styles.stats}>
              {(
                [
                  [t('pendingHandoffs'), current.pendingHandoffs, 'AWAITING_HUMAN'],
                  [t('activeConversations'), current.activeConversations, 'ACTIVE'],
                  [t('withStaff'), current.humanConversations, 'HUMAN_ACTIVE'],
                ] as const
              ).map(([label, value, status]) => (
                <Link key={status} href={`/conversations?status=${status}`} className={styles.stat}>
                  <span className={styles.statValue}>{format.number(value)}</span>
                  <span className={styles.statLabel}>{label}</span>
                </Link>
              ))}
            </div>
            <section className={uiStyles.card}>
              <h2>{t('lastWeek')}</h2>
              <DailyTable daily={daily} />
            </section>
          </>
        )}
      </QueryState>
      <section className={uiStyles.card}>
        <h2>{t('recentAI')}</h2>
        <QueryState query={runs}>
          {(page) => (
            <DataTable
              columns={runColumns}
              rows={page.items}
              rowHref={(r) => `/ai-activity/${r.id}`}
            />
          )}
        </QueryState>
        <Link href="/ai-activity">{t('viewAll')}</Link>
      </section>
    </>
  );
}
