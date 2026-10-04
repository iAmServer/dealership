'use client';

import type { DailyMetrics } from '@dealership/types';
import { useTranslations } from 'next-intl';
import uiStyles from '@/components/ui/ui.module.scss';
import { useFormat } from '@/hooks/useFormat';

/** Newest day first. */
export function DailyTable({ daily }: { daily: DailyMetrics[] }) {
  const t = useTranslations('AIActivity');
  const format = useFormat();
  const columns: [string, (d: DailyMetrics) => string][] = [
    [t('conversations'), (d) => format.number(d.conversations)],
    [t('handoffs'), (d) => format.number(d.handoffs)],
    [t('leads'), (d) => format.number(d.leadsCreated)],
    [t('runs'), (d) => format.number(d.aiRuns)],
    [t('failureRate'), (d) => (d.aiRuns ? format.percent(d.failedRuns / d.aiRuns) : '—')],
  ];
  return (
    <div className={uiStyles.tableWrap}>
      <table className={uiStyles.table}>
        <caption className={uiStyles.muted}>{t('daily')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('date')}</th>
            {columns.map(([label]) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...daily].reverse().map((day) => (
            <tr key={day.date}>
              <th scope="row">{format.day(day.date)}</th>
              {columns.map(([label, value]) => (
                <td key={label}>{value(day)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
