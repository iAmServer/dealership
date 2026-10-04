'use client';

import type { DealershipRole, StaffUser } from '@dealership/types';
import { useTranslations } from 'next-intl';
import type { FormEvent } from 'react';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';
import { useAuthStore } from '@/lib/auth-store';
import { personName } from '@/lib/format';

export const DEALERSHIP_ROLES: DealershipRole[] = [
  'DEALERSHIP_ADMIN',
  'SALES_MANAGER',
  'SALES_AGENT',
  'SERVICE_MANAGER',
  'SERVICE_ADVISOR',
  'FINANCE_USER',
];

/** Staff and roles. An admin can't change their own role or deactivate themselves. */
export function UsersSettings() {
  const t = useTranslations('Settings');
  const tRole = useTranslations('Roles');
  const tLocale = useTranslations('Enums.Locale');
  const format = useFormat();
  const me = useAuthStore((state) => state.user?.id);
  const users = useApiQuery<StaffUser[]>('/users');
  const write = useApiMutation(['/users']);
  const patch = (id: string, body: Partial<StaffUser>) =>
    write.mutate({ method: 'PATCH', path: `/users/${encodeURIComponent(id)}`, body });

  const columns: Column<StaffUser>[] = [
    {
      key: 'name',
      header: t('lastName'),
      render: (u) => `${personName(u)}${u.id === me ? ` (${t('you')})` : ''}`,
    },
    { key: 'email', header: t('email'), render: (u) => u.email },
    {
      key: 'role',
      header: t('role'),
      render: (u) => (
        <select
          aria-label={`${t('role')} · ${personName(u)}`}
          value={u.role}
          disabled={u.id === me}
          onChange={(e) => patch(u.id, { role: e.target.value as DealershipRole })}
        >
          {DEALERSHIP_ROLES.map((role) => (
            <option key={role} value={role}>
              {tRole(role)}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: 'login',
      header: t('lastLogin'),
      render: (u) => (u.lastLoginAt ? format.dateTime(u.lastLoginAt) : t('never')),
    },
    {
      key: 'active',
      header: t('active'),
      render: (u) =>
        u.id === me ? (
          '—'
        ) : (
          <button
            type="button"
            className={u.isActive ? uiStyles.dangerButton : uiStyles.secondaryButton}
            onClick={() => patch(u.id, { isActive: !u.isActive })}
          >
            {u.isActive ? t('deactivate') : t('reactivate')}
          </button>
        ),
    },
  ];

  function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = Object.fromEntries(new FormData(element));
    write.mutate(
      { method: 'POST', path: '/users', body: form },
      { onSuccess: () => element.reset() },
    );
  }

  return (
    <section className={uiStyles.card}>
      <h2>{t('usersTitle')}</h2>
      <QueryState query={users}>{(list) => <DataTable columns={columns} rows={list} />}</QueryState>
      <details>
        <summary>{t('newUser')}</summary>
        <form className={uiStyles.form} onSubmit={onCreate}>
          <label className={uiStyles.field}>
            <span>{t('firstName')}</span>
            <input name="firstName" required maxLength={80} />
          </label>
          <label className={uiStyles.field}>
            <span>{t('lastName')}</span>
            <input name="lastName" required maxLength={80} />
          </label>
          <label className={uiStyles.field}>
            <span>{t('email')}</span>
            <input name="email" type="email" required maxLength={254} />
          </label>
          <label className={uiStyles.field}>
            <span>{t('role')}</span>
            <select name="role" defaultValue="SALES_AGENT">
              {DEALERSHIP_ROLES.map((role) => (
                <option key={role} value={role}>
                  {tRole(role)}
                </option>
              ))}
            </select>
          </label>
          <label className={uiStyles.field}>
            <span>{t('language')}</span>
            <select name="locale" defaultValue="en">
              <option value="en">{tLocale('en')}</option>
              <option value="fr-CA">{tLocale('fr-CA')}</option>
            </select>
          </label>
          <label className={uiStyles.field}>
            <span>{t('password')}</span>
            <input
              name="password"
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
          <p className={uiStyles.muted}>{t('passwordHint')}</p>
          <div className={uiStyles.actions}>
            <button type="submit" className={uiStyles.primaryButton} disabled={write.isPending}>
              {t('create')}
            </button>
          </div>
        </form>
      </details>
      {write.isError && <ErrorMessage error={write.error} />}
    </section>
  );
}
