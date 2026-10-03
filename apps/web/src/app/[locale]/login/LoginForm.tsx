'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { useRouter } from '@/i18n/navigation';
import { login } from '@/lib/api-client';
import styles from './login.module.scss';

/** Only same-app paths are accepted as a post-login destination. */
function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

export function LoginForm() {
  const t = useTranslations('Login');
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    setError(null);
    try {
      await login(String(form.get('email')), String(form.get('password')));
      router.replace(safeNext(searchParams.get('next')));
    } catch (caught) {
      setError(caught);
      setSubmitting(false);
    }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={(event) => void onSubmit(event)}>
        <div className={styles.header}>
          <h1>{t('title')}</h1>
          <LanguageSwitcher />
        </div>
        <p className={styles.subtitle}>{t('subtitle')}</p>
        <label className={styles.field}>
          <span>{t('email')}</span>
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label className={styles.field}>
          <span>{t('password')}</span>
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error !== null && <ErrorMessage error={error} />}
        <button type="submit" className={styles.submit} disabled={submitting}>
          {submitting ? t('submitting') : t('submit')}
        </button>
      </form>
    </main>
  );
}
