'use client';

import { useTranslations } from 'next-intl';
import { ApiRequestError } from '@/lib/api-client';
import styles from './ui.module.scss';

export function ErrorMessage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTranslations('Errors');
  const tCommon = useTranslations('Common');
  const code = error instanceof ApiRequestError ? error.code : 'UNKNOWN';
  return (
    <div role="alert" className={styles.error}>
      <p>{t(code)}</p>
      {onRetry && (
        <button type="button" className={styles.secondaryButton} onClick={onRetry}>
          {tCommon('retry')}
        </button>
      )}
    </div>
  );
}
