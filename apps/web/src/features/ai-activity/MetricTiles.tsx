'use client';

import type { AnalyticsOverview } from '@dealership/types';
import { useTranslations } from 'next-intl';
import styles from '@/features/dashboard/dashboard.module.scss';
import { useFormat } from '@/hooks/useFormat';

/** The period's assistant totals (AI Activity). */
export function MetricTiles({ period }: { period: AnalyticsOverview['period'] }) {
  const t = useTranslations('AIActivity');
  const format = useFormat();
  const failureRate = period.aiRuns ? period.failedRuns / period.aiRuns : 0;
  const tiles: [string, string][] = [
    [t('runs'), format.number(period.aiRuns)],
    [t('failureRate'), format.percent(failureRate)],
    [
      t('avgLatency'),
      period.avgLatencyMs === undefined
        ? '—'
        : t('ms', { value: format.number(period.avgLatencyMs) }),
    ],
    [t('tokens'), format.number(period.totalTokens)],
    [t('handoffs'), format.number(period.handoffs)],
    [t('guardrailBlocks'), format.number(period.guardrailBlocks)],
    [t('modelFallbacks'), format.number(period.modelFallbacks)],
    [t('leadsByAssistant'), format.number(period.leadsByAssistant)],
  ];
  return (
    <div className={styles.stats}>
      {tiles.map(([label, value]) => (
        <div key={label} className={styles.stat}>
          <span className={styles.statValue}>{value}</span>
          <span className={styles.statLabel}>{label}</span>
        </div>
      ))}
    </div>
  );
}
