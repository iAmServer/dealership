'use client';

import type {
  AgentName,
  AIRunListItem,
  AIRunStatus,
  AnalyticsOverview,
  Page,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { FilterSelect } from '@/components/ui/FilterSelect';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { useListParams } from '@/hooks/useListParams';
import { DailyTable } from './DailyTable';
import { MetricTiles } from './MetricTiles';
import { UsageTable } from './UsageTable';

const FILTERS = ['status', 'agent', 'days'] as const;
const STATUSES: AIRunStatus[] = ['SUCCEEDED', 'FAILED', 'RUNNING'];
const AGENTS: AgentName[] = ['ORCHESTRATOR', 'SALES', 'SERVICE', 'RECEPTION', 'FOLLOW_UP'];
const PERIODS = ['7', '30', '90'];
export const RUN_STATUS_TONE: Record<AIRunStatus, BadgeTone> = {
  SUCCEEDED: 'positive',
  FAILED: 'negative',
  RUNNING: 'info',
};

/** AI Activity (SPEC §31–32): totals for a period, day by day, and every run. */
export function AIActivityView() {
  const t = useTranslations('AIActivity');
  const tStatus = useTranslations('Enums.AIRunStatus');
  const tAgent = useTranslations('Enums.AgentName');
  const format = useFormat();
  const { params, update } = useListParams(FILTERS);
  const days = params.days ?? '7';
  const overview = useApiQuery<AnalyticsOverview>('/analytics/overview', { days });
  const runs = useApiQuery<Page<AIRunListItem>>('/ai/runs', {
    status: params.status,
    agent: params.agent,
    page: params.page,
  });

  const columns: Column<AIRunListItem>[] = [
    { key: 'started', header: t('started'), render: (r) => format.dateTime(r.startedAt) },
    {
      key: 'status',
      header: t('status'),
      render: (r) => <Badge tone={RUN_STATUS_TONE[r.status]}>{tStatus(r.status)}</Badge>,
    },
    { key: 'agent', header: t('agent'), render: (r) => tAgent(r.agent) },
    { key: 'model', header: t('model'), render: (r) => r.model },
    {
      key: 'latency',
      header: t('latency'),
      render: (r) =>
        r.latencyMs === undefined ? '—' : t('ms', { value: format.number(r.latencyMs) }),
    },
    { key: 'tokens', header: t('tokens'), render: (r) => format.number(r.totalTokens) },
    { key: 'tools', header: t('toolCalls'), render: (r) => format.number(r.toolCallCount) },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      <div className={uiStyles.filters}>
        <label className={uiStyles.field}>
          <span>{t('period')}</span>
          <select value={days} onChange={(e) => update({ days: e.target.value })}>
            {PERIODS.map((value) => (
              <option key={value} value={value}>
                {t('days', { days: value })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <QueryState query={overview}>
        {(data) => (
          <>
            <MetricTiles period={data.period} />
            <section className={uiStyles.card}>
              <DailyTable daily={data.daily} />
            </section>
            <section className={uiStyles.card}>
              <UsageTable usage={data.usageByProvider} />
            </section>
          </>
        )}
      </QueryState>
      <div className={uiStyles.filters}>
        <FilterSelect
          label={t('status')}
          value={params.status}
          options={STATUSES.map((s) => ({ value: s, label: tStatus(s) }))}
          onChange={(status) => update({ status })}
        />
        <FilterSelect
          label={t('agent')}
          value={params.agent}
          options={AGENTS.map((a) => ({ value: a, label: tAgent(a) }))}
          onChange={(agent) => update({ agent })}
        />
      </div>
      <QueryState query={runs}>
        {(page) =>
          page.items.length ? (
            <>
              <DataTable
                columns={columns}
                rows={page.items}
                rowHref={(r) => `/ai-activity/${r.id}`}
              />
              <Pagination page={page} onChange={(next) => update({ page: next })} />
            </>
          ) : (
            <p className={uiStyles.muted}>{t('noRuns')}</p>
          )
        }
      </QueryState>
    </>
  );
}
