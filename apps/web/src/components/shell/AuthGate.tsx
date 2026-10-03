'use client';

import { useTranslations } from 'next-intl';
import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { refreshSession } from '@/lib/api-client';
import { useAuthStore } from '@/lib/auth-store';

/** Restores the session from the refresh cookie, or sends the user to sign in. */
export function AuthGate({ children }: { children: ReactNode }) {
  const t = useTranslations('Common');
  const status = useAuthStore((state) => state.status);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'unknown') void refreshSession();
    if (status === 'anonymous') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  if (status !== 'authenticated') return <p style={{ padding: '2rem' }}>{t('loading')}</p>;
  return <>{children}</>;
}
