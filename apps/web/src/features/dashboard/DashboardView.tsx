'use client';

import type { DealershipSummary, Page, Permission } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import styles from './dashboard.module.scss';
import { HomeMetrics } from './HomeMetrics';

interface Stat {
  label: string;
  path: string;
  params: Record<string, string | number>;
  href: string;
  permission: Permission;
}

function StatCard({ stat }: { stat: Stat }) {
  const allowed = useCan(stat.permission);
  const query = useApiQuery<Page<unknown>>(
    stat.path,
    { ...stat.params, pageSize: 1 },
    { enabled: allowed },
  );
  const format = useFormat();
  if (!allowed) return null;
  return (
    <Link href={stat.href} className={styles.stat}>
      <span className={styles.statValue}>{query.data ? format.number(query.data.total) : '…'}</span>
      <span className={styles.statLabel}>{stat.label}</span>
    </Link>
  );
}

export function DashboardView() {
  const t = useTranslations('Dashboard');
  const tLocale = useTranslations('Enums.Locale');
  const tCommon = useTranslations('Common');
  const format = useFormat();
  const dealership = useApiQuery<DealershipSummary>('/dealership');
  const canSeeAnalytics = useCan('analytics:read');
  // Fixed once per visit so the "upcoming" query key stays stable.
  const now = useMemo(() => new Date().toISOString(), []);

  const stats: Stat[] = [
    {
      label: t('availableVehicles'),
      path: '/vehicles',
      params: { status: 'AVAILABLE' },
      href: '/vehicles?status=AVAILABLE',
      permission: 'inventory:read',
    },
    {
      label: t('newLeads'),
      path: '/leads',
      params: { status: 'NEW' },
      href: '/leads?status=NEW',
      permission: 'leads:read',
    },
    {
      label: t('upcomingAppointments'),
      path: '/appointments',
      params: { from: now },
      href: '/appointments?when=upcoming',
      permission: 'appointments:read',
    },
    {
      label: t('customers'),
      path: '/customers',
      params: {},
      href: '/customers',
      permission: 'customers:read',
    },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      {canSeeAnalytics && <HomeMetrics />}
      <div className={styles.stats}>
        {stats.map((stat) => (
          <StatCard key={stat.path} stat={stat} />
        ))}
      </div>
      <QueryState query={dealership}>
        {(d) => (
          <section className={uiStyles.card}>
            <h2>
              {d.name} {d.isDemo && <Badge tone="warning">{tCommon('demoData')}</Badge>}
            </h2>
            <DetailList
              items={[
                [
                  t('address'),
                  [d.addressLine, d.city, d.province, d.postalCode].filter(Boolean).join(', ') ||
                    '—',
                ],
                [t('phone'), format.phone(d.phone ?? undefined)],
                [t('email'), d.email ?? '—'],
                [t('website'), d.website ?? '—'],
                [t('timeZone'), d.timeZone],
                [
                  t('languages'),
                  d.supportedLocales
                    .map((l) => (l === 'en' || l === 'fr-CA' ? tLocale(l) : l))
                    .join(', '),
                ],
              ]}
            />
          </section>
        )}
      </QueryState>
    </>
  );
}
