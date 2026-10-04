'use client';

import { useTranslations } from 'next-intl';
import styles from './conversations.module.scss';

export function LiveIndicator({ live }: { live: boolean }) {
  const t = useTranslations('Conversations');
  return (
    <span className={styles.live} data-live={live} role="status">
      {live ? t('live') : t('polling')}
    </span>
  );
}
