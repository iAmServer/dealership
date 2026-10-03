'use client';

import { hasPermission } from '@dealership/config';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { useAuthStore } from '@/lib/auth-store';
import { useUiStore } from '@/lib/ui-store';
import { NAV_ITEMS } from './nav-items';
import styles from './shell.module.scss';

export function Sidebar() {
  const t = useTranslations('Nav');
  const pathname = usePathname();
  const role = useAuthStore((state) => state.user?.role);
  const { sidebarOpen, closeSidebar } = useUiStore();
  const items = NAV_ITEMS.filter((item) => role && hasPermission(role, item.permission));

  return (
    <nav className={`${styles.sidebar} ${sidebarOpen ? styles.open : ''}`} aria-label={t('menu')}>
      <ul>
        {items.map((item) =>
          item.comingSoon ? (
            <li key={item.key}>
              <span className={styles.disabled} title={t('comingSoon')} aria-disabled="true">
                {t(item.key)}
              </span>
            </li>
          ) : (
            <li key={item.key}>
              <Link
                href={item.href}
                onClick={closeSidebar}
                aria-current={pathname.startsWith(item.href) ? 'page' : undefined}
                className={pathname.startsWith(item.href) ? styles.active : undefined}
              >
                {t(item.key)}
              </Link>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}
