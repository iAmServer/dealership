'use client';

import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { Tabs, type Tab } from '@/components/ui/Tabs';
import { useCan } from '@/hooks/useCan';
import { ChatWidgetSettings } from './ChatWidgetSettings';
import { ClosingSettings } from './ClosingSettings';
import { EscalationSettingsForm } from './EscalationSettingsForm';
import { FollowUpSettings } from './FollowUpSettings';
import { IntegrationsSettings } from './IntegrationsSettings';
import { UsersSettings } from './UsersSettings';

export function SettingsView() {
  const t = useTranslations('Settings');
  const canManageUsers = useCan('users:manage');
  const canManageDealership = useCan('dealership:manage');
  const tabs: (Tab | false)[] = [
    canManageUsers && { id: 'team', label: t('tabs.team'), content: <UsersSettings /> },
    {
      id: 'follow-up',
      label: t('tabs.followUp'),
      content: (
        <>
          <EscalationSettingsForm />
          <FollowUpSettings />
        </>
      ),
    },
    canManageDealership && {
      id: 'closing',
      label: t('tabs.closing'),
      content: <ClosingSettings />,
    },
    { id: 'chat-widget', label: t('tabs.chatWidget'), content: <ChatWidgetSettings /> },
    { id: 'integrations', label: t('tabs.integrations'), content: <IntegrationsSettings /> },
  ];
  return (
    <>
      <PageHeader title={t('title')} />
      <Tabs label={t('title')} tabs={tabs.filter((tab): tab is Tab => !!tab)} />
    </>
  );
}
