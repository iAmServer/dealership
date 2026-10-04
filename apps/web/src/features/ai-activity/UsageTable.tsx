'use client';

import { AI_PROVIDERS } from '@dealership/config';
import type { ProviderUsage } from '@dealership/types';
import { useTranslations } from 'next-intl';
import uiStyles from '@/components/ui/ui.module.scss';
import { useFormat } from '@/hooks/useFormat';

const labelOf = (id: string) => AI_PROVIDERS.find((p) => p.id === id)?.label ?? id;

/** Tokens per provider over the period, and who is billed (Stage 8.6). */
export function UsageTable({ usage }: { usage: ProviderUsage[] }) {
  const t = useTranslations('AIActivity');
  const format = useFormat();
  return (
    <div className={uiStyles.tableWrap}>
      <table className={uiStyles.table}>
        <caption className={uiStyles.muted}>{t('usageByProvider')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('provider')}</th>
            <th scope="col">{t('runs')}</th>
            <th scope="col">{t('tokens')}</th>
            <th scope="col">{t('billedTo')}</th>
          </tr>
        </thead>
        <tbody>
          {usage.length ? (
            usage.map((row) => (
              <tr key={row.provider}>
                <th scope="row">{labelOf(row.provider)}</th>
                <td>{format.number(row.runs)}</td>
                <td>{format.number(row.totalTokens)}</td>
                <td>{row.dealershipKey ? t('billedDealership') : t('billedPlatform')}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={4}>{t('noUsage')}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
