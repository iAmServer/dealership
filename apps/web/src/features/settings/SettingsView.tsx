'use client';

import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { useCan } from '@/hooks/useCan';
import { ChatWidgetSettings } from './ChatWidgetSettings';
import { EscalationSettingsForm } from './EscalationSettingsForm';
import { FollowUpSettings } from './FollowUpSettings';
import { IntegrationsSettings } from './IntegrationsSettings';
import { UsersSettings } from './UsersSettings';

export function SettingsView() {
  const t = useTranslations('Settings');
  const canManageUsers = useCan('users:manage');
  return (
    <>
      <PageHeader title={t('title')} />
      {canManageUsers && <UsersSettings />}
      <EscalationSettingsForm />
      <FollowUpSettings />
      <ChatWidgetSettings />
      <IntegrationsSettings />
    </>
  );
}
