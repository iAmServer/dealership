import { describe, expect, it } from 'vitest';
import { ScriptedChatModel } from '../orchestrator/scripted-model.js';
import { draftFollowUp, isSafeDraft } from './draft.js';

const template =
  'Bonjour Léa, merci d’avoir communiqué avec Rallye Nissan. Voulez-vous prendre rendez-vous? Répondez ARRÊT pour vous désabonner.';
const request = {
  dealershipName: 'Rallye Nissan',
  locale: 'fr-CA' as const,
  template,
  details: ['véhicule : Rogue 2026'],
};

describe('draftFollowUp', () => {
  it('uses a safe draft, written in the customer’s language', async () => {
    const draft =
      'Bonjour Léa! Le Rogue 2026 vous intéresse toujours? On peut fixer un essai routier. Répondez ARRÊT pour vous désabonner.';
    const model = new ScriptedChatModel(() => draft);
    expect(await draftFollowUp(model, request)).toEqual({ text: draft, drafted: true });
    expect(model.calls[0]!.system).toMatch(/French/);
    expect(model.calls[0]!.system).toContain(template);
  });

  it('falls back to the template when the draft invents a price, drops STOP, or fails', async () => {
    const withPrice = new ScriptedChatModel(
      () =>
        'Bonjour Léa, le Rogue est à 29 999 $ cette semaine! Répondez ARRÊT pour vous désabonner.',
    );
    expect(await draftFollowUp(withPrice, request)).toEqual({ text: template, drafted: false });
    const noOptOut = new ScriptedChatModel(() => 'Bonjour Léa, on vous attend!');
    expect((await draftFollowUp(noOptOut, request)).drafted).toBe(false);
    const failing = new ScriptedChatModel(() => {
      throw new Error('provider down');
    });
    expect(await draftFollowUp(failing, request)).toEqual({ text: template, drafted: false });
  });

  it('rejects links, phone numbers and over-long drafts', () => {
    const base = 'Reply STOP to opt out.';
    expect(isSafeDraft(`Book at https://example.com. ${base}`, base)).toBe(false);
    expect(isSafeDraft(`Call 506-555-0100. ${base}`, base)).toBe(false);
    expect(isSafeDraft(`${'a'.repeat(320)} ${base}`, base)).toBe(false);
    expect(isSafeDraft(`See you soon! ${base}`, base)).toBe(true);
  });
});
