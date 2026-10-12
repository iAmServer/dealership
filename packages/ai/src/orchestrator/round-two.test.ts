import { describe, expect, it } from 'vitest';
import { detectMessageLanguage } from '../agent/language.js';
import { findViolation, missingDisclosure } from './guardrails.js';

/** Unit checks behind the round-2 transcript fixes. */
describe('language of short, misspelled messages', () => {
  it('reads typos and Acadian or Québécois chat as French', () => {
    for (const text of [
      'Bonjuor',
      'bonjou',
      'Je cherche un VUS pas cher, genre 150 aux deux semaines',
      "C'est quoi le taux?",
      "Je peux-tu parler à quelqu'un?",
    ])
      expect(detectMessageLanguage(text), text).toBe('fr-CA');
    expect(detectMessageLanguage('what about a sedan?')).toBe('en');
  });
});

describe('guardrail findings', () => {
  const search = [{ tool: 'searchInventory', ok: true, data: { count: 0, vehicles: [] } }];

  it('says which amount or phrase tripped a check', () => {
    const quote = [{ tool: 'calculatePayment', ok: true, data: { payment: 275.72 } }];
    expect(findViolation('That saves you $34.62 a payment.', quote, '')).toEqual({
      violation: 'UNBACKED_PRICE',
      detail: '$34.62',
    });
  });

  it('lets the agent say what it does not have in stock', () => {
    for (const reply of [
      "We don't have any sedans in stock right now, but here's what's close.",
      'Nous n’avons aucune berline en stock pour le moment.',
      'No Sentras in stock at the moment.',
    ])
      expect(findViolation(reply, search, ''), reply).toBeUndefined();
    expect(findViolation('The Sentra is in stock.', search, '')?.violation).toBe(
      'UNBACKED_AVAILABILITY',
    );
  });
});

describe('one disclosure per message', () => {
  const quotes = [72, 84, 96].map((termMonths, i) => ({
    payment: [275.72, 255.72, 235.72][i]!,
    apr: 9.99,
    termMonths,
    frequency: 'biweekly',
    numberOfPayments: 0,
    down: 0,
    onApprovedCredit: true,
  }));
  const results = [
    {
      tool: 'comparePaymentOptions',
      ok: true,
      data: { base: quotes[0], variations: quotes.slice(1) },
    },
  ];
  const reply = 'Here are three ways: $275.72, $255.72 or $235.72 every two weeks.';

  it('is a single line for several quotes, in English', () => {
    const line = missingDisclosure(reply, results, 'en')!;
    expect(line.split('\n')).toHaveLength(1);
    expect(line).toMatch(/^Estimates, on approved credit \(OAC\): /);
    expect(line.match(/9\.99% APR/g)).toHaveLength(3);
  });

  it('merges quotes on the same terms, and is in French for French replies', () => {
    const same = [
      {
        tool: 'comparePaymentOptions',
        ok: true,
        data: { base: { ...quotes[0] }, variations: [{ ...quotes[0], payment: 255.72 }] },
      },
    ];
    const line = missingDisclosure('275,72 $ ou 255,72 $ aux deux semaines.', same, 'fr-CA')!;
    expect(line).toBe(
      'Estimations sous réserve d’approbation de crédit : 72 mois à 9,99 % (taux), versements aux deux semaines, mise de fonds de 0 $, taxes et frais inclus.',
    );
  });
});
