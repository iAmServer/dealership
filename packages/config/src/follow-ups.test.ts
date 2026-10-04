import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOLLOW_UP_TEMPLATES,
  FOLLOW_UP_TRIGGERS,
  followUpTemplate,
  renderTemplate,
  unknownPlaceholders,
} from './follow-ups.js';
import { SUPPORTED_LOCALES } from './locale.js';

describe('follow-up templates', () => {
  it('has every default in both languages, each with the opt-out instruction', () => {
    for (const trigger of FOLLOW_UP_TRIGGERS)
      for (const locale of SUPPORTED_LOCALES) {
        const template = DEFAULT_FOLLOW_UP_TEMPLATES[trigger][locale];
        expect(template.body).toMatch(locale === 'fr-CA' ? /ARRÊT/ : /STOP/);
        expect(unknownPlaceholders(template.body + template.subject)).toEqual([]);
      }
  });

  it('uses a custom set when there is one, and gives nothing for an untranslated language', () => {
    const custom = { en: { subject: 'Hi', body: 'Hello {firstName}' } };
    expect(followUpTemplate('NEW_LEAD', custom, 'en')).toEqual(custom.en);
    expect(followUpTemplate('NEW_LEAD', custom, 'fr-CA')).toBeUndefined();
    expect(followUpTemplate('NEW_LEAD', null, 'fr-CA')?.body).toMatch(/^Bonjour/);
  });

  it('fills placeholders and flags unknown ones', () => {
    expect(
      renderTemplate('Hi {firstName}, the {vehicle} at {dealershipName}.', {
        firstName: 'Léa',
        dealershipName: 'Rallye Nissan',
      }),
    ).toBe('Hi Léa, the at Rallye Nissan.');
    expect(unknownPlaceholders('Hi {firstName} {price}')).toEqual(['price']);
  });
});
