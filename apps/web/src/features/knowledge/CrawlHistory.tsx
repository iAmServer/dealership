'use client';

import type { CrawlRunSummary } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import uiStyles from '@/components/ui/ui.module.scss';
import { useFormat } from '@/hooks/useFormat';
import { CRAWL_STATUS_TONE, isKnownReason } from './status';

export function CrawlHistory({ crawls }: { crawls: CrawlRunSummary[] }) {
  const t = useTranslations('Knowledge');
  const tStatus = useTranslations('Enums.CrawlStatus');
  const tTrigger = useTranslations('Enums.CrawlTrigger');
  const tIssue = useTranslations('Enums.CrawlIssue');
  const format = useFormat();
  // Known skip reasons are translated; anything else is a technical error message.
  const reason = (value: string) => (isKnownReason(value) ? tIssue(value) : value);

  const columns: Column<CrawlRunSummary>[] = [
    { key: 'started', header: t('started'), render: (c) => format.dateTime(c.startedAt) },
    { key: 'trigger', header: t('trigger'), render: (c) => tTrigger(c.trigger) },
    {
      key: 'status',
      header: t('status'),
      render: (c) => (
        <span title={c.errorMessage}>
          <Badge tone={CRAWL_STATUS_TONE[c.status]}>{tStatus(c.status)}</Badge>
        </span>
      ),
    },
    {
      key: 'pages',
      header: t('pages'),
      render: (c) =>
        t('crawlCounts', {
          indexed: c.pagesIndexed,
          unchanged: c.pagesUnchanged,
          skipped: c.pagesSkipped,
          failed: c.pagesFailed,
          removed: c.pagesRemoved,
        }),
    },
    {
      key: 'issues',
      header: t('issues'),
      render: (c) =>
        c.issues.length ? (
          <details>
            <summary>{t('issueCount', { count: c.issues.length })}</summary>
            <ul className={uiStyles.small}>
              {c.issues.map((issue) => (
                <li key={issue.url}>
                  {issue.url} — {reason(issue.reason)}
                </li>
              ))}
            </ul>
          </details>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <section className={uiStyles.card}>
      <h2>{t('crawls')}</h2>
      {crawls.length ? (
        <DataTable columns={columns} rows={crawls} />
      ) : (
        <p className={uiStyles.muted}>{t('noCrawls')}</p>
      )}
    </section>
  );
}
