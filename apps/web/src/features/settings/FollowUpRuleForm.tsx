'use client';

import type { FollowUpRuleView, FollowUpTemplates, Locale } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';

const LOCALES: Locale[] = ['en', 'fr-CA'];
const PATH = '/follow-ups/rules';

/** Reads the custom template fields; an empty body leaves that language out (which blocks its sends). */
function templatesFrom(form: FormData): FollowUpTemplates | null {
  const entries = LOCALES.flatMap((locale) => {
    const body = String(form.get(`body-${locale}`) ?? '').trim();
    const subject = String(form.get(`subject-${locale}`) ?? '').trim();
    return body ? [[locale, { subject, body }] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : null;
}

/** One trigger's rule: whether it runs, when, how often, on which channel, and its wording. */
export function FollowUpRuleForm({ rule }: { rule: FollowUpRuleView }) {
  const t = useTranslations('Settings');
  const tTrigger = useTranslations('Enums.FollowUpTrigger');
  const tChannel = useTranslations('Enums.NotificationChannel');
  const tLocale = useTranslations('Enums.Locale');
  const save = useApiMutation<FollowUpRuleView[]>([PATH]);
  const label = tTrigger(rule.trigger);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      method: 'PUT',
      path: `${PATH}/${rule.trigger}`,
      body: {
        enabled: form.get('enabled') === 'on',
        delayMinutes: Number(form.get('delayMinutes')),
        maxAttempts: Number(form.get('maxAttempts')),
        channel: form.get('channel'),
        useAssistant: form.get('useAssistant') === 'on',
        templates: form.get('custom') === 'on' ? templatesFrom(form) : null,
      },
    });
  }

  return (
    <form className={uiStyles.card} onSubmit={onSubmit} aria-label={label}>
      <h3>{label}</h3>
      <div className={uiStyles.form}>
        <label className={uiStyles.field}>
          <input type="checkbox" name="enabled" defaultChecked={rule.enabled} />
          <span>{t('followUpEnabled')}</span>
        </label>
        <label className={uiStyles.field}>
          <span>
            {rule.trigger === 'APPOINTMENT_REMINDER' ? t('reminderBefore') : t('followUpDelay')}
          </span>
          <input
            name="delayMinutes"
            type="number"
            min={0}
            step={15}
            defaultValue={rule.delayMinutes}
          />
        </label>
        <label className={uiStyles.field}>
          <span>{t('maxAttempts')}</span>
          <input name="maxAttempts" type="number" min={1} max={5} defaultValue={rule.maxAttempts} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('channel')}</span>
          <select name="channel" defaultValue={rule.channel}>
            {(['SMS', 'EMAIL'] as const).map((channel) => (
              <option key={channel} value={channel}>
                {tChannel(channel)}
              </option>
            ))}
          </select>
        </label>
        <label className={uiStyles.field}>
          <input type="checkbox" name="useAssistant" defaultChecked={rule.useAssistant} />
          <span>{t('useAssistant')}</span>
        </label>
      </div>
      <details>
        <summary>{t('templates')}</summary>
        <label className={uiStyles.field}>
          <input type="checkbox" name="custom" defaultChecked={rule.templates !== null} />
          <span>{t('customTemplates')}</span>
        </label>
        <p className={`${uiStyles.muted} ${uiStyles.small}`}>{t('templatesHint')}</p>
        {LOCALES.map((locale) => {
          const template = rule.templates?.[locale] ?? rule.defaults[locale];
          return (
            <fieldset key={locale} className={uiStyles.form}>
              <legend>{tLocale(locale)}</legend>
              <label className={uiStyles.field}>
                <span>{t('templateSubject')}</span>
                <input name={`subject-${locale}`} defaultValue={template.subject} />
              </label>
              <label className={uiStyles.field}>
                <span>{t('templateBody')}</span>
                <textarea name={`body-${locale}`} rows={3} defaultValue={template.body} />
              </label>
            </fieldset>
          );
        })}
      </details>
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
