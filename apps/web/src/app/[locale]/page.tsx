import { hasLocale, useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { use } from 'react';
import { ApiStatus } from '@/components/ApiStatus';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { routing } from '@/i18n/routing';
import styles from './page.module.scss';

export default function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = useTranslations('Home');

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>{t('heading')}</h1>
        <LanguageSwitcher />
      </header>
      <p>{t('intro')}</p>
      <ApiStatus />
    </main>
  );
}
