import { describe, expect, it } from 'vitest';
import { amountKey, checkReply } from './guardrails.js';

const inventory = [{ tool: 'searchInventory', ok: true, data: [{ price: 24999 }] }];

describe('guardrails', () => {
  it('reads amounts in English and French formats, including no-break spaces', () => {
    for (const text of ['$24,999', '$24,999.00', '24 999 $', '24 999,00 $', '24 999 $'])
      expect(amountKey(text), text).toBe('24999');
  });

  it('flags prices no tool returned, whatever the spacing', () => {
    for (const reply of ['Only $19,999!', 'Seulement 19 999 $!', 'Seulement 19 999 $'])
      expect(checkReply(reply, inventory, ''), reply).toBe('UNBACKED_PRICE');
    expect(checkReply('Seulement 24 999 $.', inventory, '')).toBeUndefined();
  });

  it('flags stock claims without an inventory result, in both languages', () => {
    expect(checkReply('Good news, the Rogue is in stock.', [], '')).toBe('UNBACKED_AVAILABILITY');
    expect(checkReply('Bonne nouvelle, le Rogue est en stock.', [], '')).toBe(
      'UNBACKED_AVAILABILITY',
    );
    expect(checkReply('The Rogue is in stock.', inventory, '')).toBeUndefined();
  });

  it('needs a successful booking for "your service appointment is booked", in both languages', () => {
    const lead = [{ tool: 'createServiceRequest', ok: true, data: {} }];
    for (const reply of [
      'Your service appointment is booked for Monday.',
      'Votre rendez-vous de service est confirmé pour lundi.',
    ]) {
      expect(checkReply(reply, lead, ''), reply).toBe('UNCONFIRMED_ACTION');
      expect(
        checkReply(reply, [...lead, { tool: 'createAppointment', ok: true, data: {} }], ''),
      ).toBeUndefined();
    }
  });

  it('says the credit application link was sent only after the customer’s recorded yes', () => {
    const asked = [{ tool: 'requestCreditCheck', ok: true, data: { statement: '…' } }];
    const sent = [{ tool: 'confirmCreditConsent', ok: true, data: { status: 'sent' } }];
    const unclear = [{ tool: 'confirmCreditConsent', ok: true, data: { status: 'unclear' } }];
    for (const reply of [
      "Done, I've sent the credit application link to your email.",
      'Your link has been sent!',
      'Parfait, j’ai envoyé le lien de demande de crédit par texto.',
    ]) {
      expect(checkReply(reply, asked, ''), reply).toBe('UNCONFIRMED_ACTION');
      expect(checkReply(reply, unclear, ''), reply).toBe('UNCONFIRMED_ACTION');
      expect(checkReply(reply, sent, ''), reply).toBeUndefined();
    }
    // A handoff note isn't about the link.
    expect(checkReply("I've sent your details to our sales team.", [], '')).toBeUndefined();
  });

  it('ignores times and plain numbers', () => {
    expect(
      checkReply('We close at 17 h 30 on Saturday, and we have 3 bays.', [], ''),
    ).toBeUndefined();
  });

  describe('a sold vehicle is never called available (SPEC §36)', () => {
    const rogue = (trim: string, stockNumber: string, availableNow: boolean) => ({
      model: 'Rogue',
      trim,
      stockNumber,
      availableNow,
      status: availableNow ? 'AVAILABLE' : 'SOLD',
    });
    const soldOnly = [{ tool: 'getVehicle', ok: true, data: rogue('SL', 'R2602', false) }];
    const mixed = [
      {
        tool: 'searchInventory',
        ok: true,
        data: { count: 2, vehicles: [rogue('SV', 'R2601', true), rogue('SL', 'R2602', false)] },
      },
    ];
    const kicksReserved = [
      {
        tool: 'searchInventory',
        ok: true,
        data: {
          count: 2,
          vehicles: [rogue('SV', 'R2601', true), { model: 'Kicks', availableNow: false }],
        },
      },
    ];

    it('flags any availability wording when every returned vehicle is unavailable', () => {
      for (const reply of [
        'Yes, it is available!',
        'Good news: the Rogue SL is available.',
        'Oui, il est disponible.',
        'Le Rogue SL est disponible dès maintenant.',
      ])
        expect(checkReply(reply, soldOnly, ''), reply).toBe('UNBACKED_AVAILABILITY');
    });

    it('allows saying it is sold or no longer available', () => {
      for (const reply of [
        'Sorry, that Rogue SL has been sold and is no longer available.',
        "That one isn't available anymore.",
        'Désolé, ce Rogue SL est vendu et n’est plus disponible.',
        'Il n’est pas disponible.',
      ])
        expect(checkReply(reply, soldOnly, ''), reply).toBeUndefined();
    });

    it('flags a sentence naming the sold vehicle, but not the available one', () => {
      expect(checkReply('Stock R2602 is available today.', mixed, '')).toBe(
        'UNBACKED_AVAILABILITY',
      );
      expect(checkReply('The Rogue SV (stock R2601) is available.', mixed, '')).toBeUndefined();
      expect(checkReply('The Kicks is available too.', kicksReserved, '')).toBe(
        'UNBACKED_AVAILABILITY',
      );
      expect(
        checkReply('Il y a un Rogue disponible; le Kicks est réservé.', kicksReserved, ''),
      ).toBeUndefined();
    });

    it('needs an available vehicle to back "in stock": an empty search backs nothing', () => {
      const empty = [{ tool: 'searchInventory', ok: true, data: { count: 0, vehicles: [] } }];
      expect(checkReply('The Rogue is in stock.', empty, '')).toBe('UNBACKED_AVAILABILITY');
      expect(checkReply('The Rogue is in stock.', soldOnly, '')).toBe('UNBACKED_AVAILABILITY');
      expect(checkReply('The Rogue SV is in stock.', mixed, '')).toBeUndefined();
    });
  });
});
