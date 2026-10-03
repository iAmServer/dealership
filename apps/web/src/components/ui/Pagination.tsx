'use client';

import type { Page } from '@dealership/types';
import { useTranslations } from 'next-intl';
import styles from './ui.module.scss';

export function Pagination({
  page,
  onChange,
}: {
  page: Page<unknown>;
  onChange: (page: number) => void;
}) {
  const t = useTranslations('Common');
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  return (
    <nav className={styles.pagination} aria-label={t('pageOf', { page: page.page, pages })}>
      <span className={styles.muted}>{t('results', { total: page.total })}</span>
      <div className={styles.pageButtons}>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={page.page <= 1}
          onClick={() => onChange(page.page - 1)}
        >
          {t('previous')}
        </button>
        <span>{t('pageOf', { page: page.page, pages })}</span>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={page.page >= pages}
          onClick={() => onChange(page.page + 1)}
        >
          {t('next')}
        </button>
      </div>
    </nav>
  );
}
