'use client';

import type { AIRunDetail } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { RUN_STATUS_TONE } from './AIActivityView';
import styles from './ai-activity.module.scss';

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** One run: its numbers, the graph's events and each tool call with arguments and result. */
export function AIRunDetailView({ id }: { id: string }) {
  const t = useTranslations('AIActivity');
  const tCommon = useTranslations('Common');
  const tStatus = useTranslations('Enums.AIRunStatus');
  const tAgent = useTranslations('Enums.AgentName');
  const format = useFormat();
  const query = useApiQuery<AIRunDetail>(`/ai/runs/${encodeURIComponent(id)}`);
  const ms = (value?: number) =>
    value === undefined ? '—' : t('ms', { value: format.number(value) });

  return (
    <QueryState query={query}>
      {(run) => (
        <>
          <PageHeader title={`${tAgent(run.agent)} · ${format.dateTime(run.startedAt)}`}>
            <Link href="/ai-activity">{tCommon('backToList')}</Link>
          </PageHeader>
          <section className={uiStyles.card}>
            <DetailList
              items={[
                [
                  t('status'),
                  <Badge key="s" tone={RUN_STATUS_TONE[run.status]}>
                    {tStatus(run.status)}
                  </Badge>,
                ],
                [t('model'), run.model],
                [t('prompt'), run.promptVersion ?? '—'],
                [t('latency'), ms(run.latencyMs)],
                [t('promptTokens'), format.number(run.promptTokens)],
                [t('completionTokens'), format.number(run.completionTokens)],
                [
                  t('conversation'),
                  run.conversationId ? (
                    <Link key="c" href={`/conversations/${run.conversationId}`}>
                      {run.conversationId}
                    </Link>
                  ) : (
                    '—'
                  ),
                ],
                [t('error'), run.errorMessage ?? '—'],
              ]}
            />
          </section>
          <section className={uiStyles.card}>
            <h2>{t('toolCalls')}</h2>
            {run.toolCalls.map((call) => (
              <details key={call.id} className={styles.call}>
                <summary>
                  <strong>{call.tool}</strong>{' '}
                  <Badge tone={call.status === 'SUCCEEDED' ? 'positive' : 'negative'}>
                    {tStatus(call.status)}
                  </Badge>{' '}
                  <span className={uiStyles.muted}>{ms(call.durationMs)}</span>
                </summary>
                <h3>{t('arguments')}</h3>
                <pre>{json(call.arguments)}</pre>
                <h3>{t('result')}</h3>
                <pre>{call.errorMessage ?? json(call.result ?? null)}</pre>
              </details>
            ))}
          </section>
          <section className={uiStyles.card}>
            <h2>{t('events')}</h2>
            <ol className={styles.events}>
              {run.events.map((event) => (
                <li key={event.id}>
                  <time dateTime={event.createdAt}>{format.time(event.createdAt)}</time>{' '}
                  <code>{event.type}</code>
                  {event.payload !== undefined && <pre>{json(event.payload)}</pre>}
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </QueryState>
  );
}
