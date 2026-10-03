'use client';

import type { WebsiteSourceConfig } from '@dealership/types';
import { useTranslations } from 'next-intl';
import type { FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';

const INTERVALS = [0, 24, 168, 720];
const lines = (value: FormDataEntryValue | null) =>
  String(value ?? '')
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);

export function CrawlSettingsForm({
  sourceId,
  config,
}: {
  sourceId: string;
  config: WebsiteSourceConfig;
}) {
  const t = useTranslations('Knowledge');
  const save = useApiMutation(['/knowledge']);
  const intervals = INTERVALS.includes(config.recrawlIntervalHours)
    ? INTERVALS
    : [...INTERVALS, config.recrawlIntervalHours].sort((a, b) => a - b);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      method: 'PATCH',
      path: `/knowledge/sources/${encodeURIComponent(sourceId)}`,
      body: {
        config: {
          allowedDomains: lines(form.get('allowedDomains')),
          startUrls: lines(form.get('startUrls')),
          maxDepth: Number(form.get('maxDepth')),
          maxPages: Number(form.get('maxPages')),
          recrawlIntervalHours: Number(form.get('recrawlIntervalHours')),
        },
      },
    });
  }

  return (
    <section className={uiStyles.card}>
      <h2>{t('crawlSettings')}</h2>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={`${uiStyles.field} ${uiStyles.grow}`}>
          <span>{t('allowedDomains')}</span>
          <input name="allowedDomains" defaultValue={config.allowedDomains.join(', ')} required />
        </label>
        <label className={`${uiStyles.field} ${uiStyles.grow}`}>
          <span>{t('startUrls')}</span>
          <textarea name="startUrls" rows={2} defaultValue={config.startUrls.join('\n')} required />
        </label>
        <label className={uiStyles.field}>
          <span>{t('maxDepth')}</span>
          <input name="maxDepth" type="number" min={0} max={10} defaultValue={config.maxDepth} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('maxPages')}</span>
          <input name="maxPages" type="number" min={1} max={1000} defaultValue={config.maxPages} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('recrawl')}</span>
          <select name="recrawlIntervalHours" defaultValue={config.recrawlIntervalHours}>
            {intervals.map((hours) => (
              <option key={hours} value={hours}>
                {t('recrawlEvery', { hours })}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
          {t('save')}
        </button>
        {save.isSuccess && (
          <span role="status" className={uiStyles.muted}>
            {t('saved')}
          </span>
        )}
      </form>
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
