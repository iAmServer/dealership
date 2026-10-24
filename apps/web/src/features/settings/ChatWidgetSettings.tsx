'use client';

import type {
  ChatWidgetMode,
  ChatWidgetPosition,
  ChatWidgetSettings as Settings,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';

const MODES: ChatWidgetMode[] = ['CHAT', 'ASK', 'CALL'];
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

/** Settings → Chat widget: what visitors are offered (chat, a voice call, or a choice), its look, and the embed code. */
export function ChatWidgetSettings() {
  const t = useTranslations('Settings');
  const query = useApiQuery<Settings>('/chat/widget');
  return (
    <section className={uiStyles.card} aria-labelledby="chat-widget">
      <h2 id="chat-widget">{t('widgetTitle')}</h2>
      <p className={uiStyles.muted}>{t('widgetHint')}</p>
      <QueryState query={query}>
        {(data) => (
          <>
            <ChatWidgetForm key={data.key} data={data} />
            <EmbedCode widgetKey={data.key} />
          </>
        )}
      </QueryState>
    </section>
  );
}

function ChatWidgetForm({ data }: { data: Settings }) {
  const t = useTranslations('Settings');
  const [mode, setMode] = useState(data.mode);
  const save = useApiMutation<Settings>(['/chat/widget']);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    save.mutate({
      method: 'PATCH',
      path: '/chat/widget',
      body: {
        enabled: form.get('enabled') === 'on',
        mode,
        color: text('color'),
        position: text('position') as ChatWidgetPosition,
        allowedOrigins: text('allowedOrigins').split(/\s+/).filter(Boolean),
      },
    });
  }

  return (
    <form className={uiStyles.form} onSubmit={onSubmit} aria-label={t('widgetTitle')}>
      <label>
        <input type="checkbox" name="enabled" defaultChecked={data.enabled} /> {t('widgetEnabled')}
      </label>
      <fieldset className={uiStyles.field}>
        <legend>{t('widgetMode')}</legend>
        {MODES.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="mode"
              checked={mode === option}
              // Calls need a speech-to-text key; a mode already saved stays selectable.
              disabled={option !== 'CHAT' && !data.voiceAvailable && data.mode !== option}
              onChange={() => setMode(option)}
            />{' '}
            {t(`widgetModes.${option}`)}
          </label>
        ))}
      </fieldset>
      <p className={`${uiStyles.muted} ${uiStyles.small}`}>
        {t(data.voiceAvailable ? 'widgetVoiceHint' : 'widgetVoiceUnavailable')}
      </p>
      <label className={uiStyles.field}>
        <span>{t('widgetColor')}</span>
        <input name="color" type="color" defaultValue={data.color} />
        <span className={uiStyles.fieldHint}>{t('widgetColorHint')}</span>
      </label>
      <label className={uiStyles.field}>
        <span>{t('widgetPosition')}</span>
        <select name="position" defaultValue={data.position}>
          <option value="RIGHT">{t('widgetPositions.RIGHT')}</option>
          <option value="LEFT">{t('widgetPositions.LEFT')}</option>
        </select>
      </label>
      <label className={uiStyles.field}>
        <span>{t('widgetOrigins')}</span>
        <textarea name="allowedOrigins" rows={3} defaultValue={data.allowedOrigins.join('\n')} />
      </label>
      <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
        {t('save')}
      </button>
      {save.isSuccess && (
        <span role="status" className={uiStyles.muted}>
          {t('saved')}
        </span>
      )}
      {save.isError && <ErrorMessage error={save.error} />}
    </form>
  );
}

/** The script tag the dealership pastes into its website. */
function EmbedCode({ widgetKey }: { widgetKey: string }) {
  const t = useTranslations('Settings');
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return (
    <>
      <h3>{t('widgetEmbed')}</h3>
      <pre aria-label={t('widgetEmbed')}>
        {`<script src="${origin}/widget.min.js" data-widget-key="${widgetKey}" data-api-url="${API_URL}" async></script>`}
      </pre>
    </>
  );
}
