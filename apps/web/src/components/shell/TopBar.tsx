'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useRouter } from '@/i18n/navigation';
import { logout } from '@/lib/api-client';
import { useAuthStore } from '@/lib/auth-store';
import { useUiStore } from '@/lib/ui-store';
import styles from './shell.module.scss';

export function TopBar() {
  const t = useTranslations('Nav');
  const tRoles = useTranslations('Roles');
  const user = useAuthStore((state) => state.user);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const router = useRouter();
  const queryClient = useQueryClient();

  async function signOut() {
    await logout();
    queryClient.clear();
    router.replace('/login');
  }

  return (
    <header className={styles.topBar}>
      <button
        type="button"
        className={styles.menuButton}
        onClick={toggleSidebar}
        aria-label={t('menu')}
      >
        ☰
      </button>
      <strong className={styles.brand}>Dealership AI</strong>
      <div className={styles.topBarRight}>
        {user && (
          <span className={styles.user}>
            {user.firstName} {user.lastName} · {tRoles(user.role)}
          </span>
        )}
        <LanguageSwitcher />
        <button type="button" className={styles.signOut} onClick={() => void signOut()}>
          {t('signOut')}
        </button>
      </div>
    </header>
  );
}
