'use client';

import type { AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { AgentModelsForm } from './AgentModelsForm';
import { AIKeysSettings } from './AIKeysSettings';
import { AISettingsForm } from './AISettingsForm';
import { BackupModelForm } from './BackupModelForm';
import { ChatWidgetSettings } from './ChatWidgetSettings';
import { EscalationSettingsForm } from './EscalationSettingsForm';
import { FollowUpSettings } from './FollowUpSettings';
import { IntegrationsSettings } from './IntegrationsSettings';
import { UsersSettings } from './UsersSettings';

export function SettingsView() {
  const t = useTranslations('Settings');
  const query = useApiQuery<AISettingsResponse>('/ai/settings');
  const canManageUsers = useCan('users:manage');
  return (
    <>
      <PageHeader title={t('title')} />
      <QueryState query={query}>
        {(data) => (
          <>
            <AISettingsForm data={data} />
            <BackupModelForm data={data} />
            <AgentModelsForm data={data} />
            <AIKeysSettings data={data} />
          </>
        )}
      </QueryState>
      {canManageUsers && <UsersSettings />}
      <EscalationSettingsForm />
      <FollowUpSettings />
      <ChatWidgetSettings />
      <IntegrationsSettings />
    </>
  );
}
