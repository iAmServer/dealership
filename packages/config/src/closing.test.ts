import { describe, expect, it } from 'vitest';
import {
  classifyConsentReply,
  creditConsentStatement,
  creditLinkMessage,
  maskDestination,
} from './closing.js';

describe('classifyConsentReply', () => {
  it.each([
    'yes',
    'Yes!',
    'yes please',
    'I agree',
    'I authorize it',
    'sure, go ahead',
    'ok',
    'oui',
    "Oui, j'accepte",
    'd’accord',
    'Oui.',
  ])('%s is a clear yes', (reply) => {
    expect(classifyConsentReply(reply)).toBe('yes');
  });

  it.each(['no', 'No thanks', 'non', 'pas maintenant', "I don't agree", 'Non merci'])(
    '%s is a no',
    (reply) => {
      expect(classifyConsentReply(reply)).toBe('no');
    },
  );

  it.each([
    'yes but wait',
    'ok wait',
    'what is a credit report?',
    'yes?',
    'maybe',
    'yes, send it to my other email',
    'oui mais',
    'not sure',
    'no problem',
    'yes, I do not mind but first tell me the rate on the other one please',
    '',
    'the blue one',
  ])('%s is unclear', (reply) => {
    expect(classifyConsentReply(reply)).toBe('unclear');
  });
});

describe('creditConsentStatement', () => {
  it('names the dealership and where the link goes, and asks for a yes or no', () => {
    const en = creditConsentStatement('en', { dealership: 'Acme', destination: 'j•••@x.com' });
    expect(en).toContain('secure link from Acme to j•••@x.com');
    expect(en).toContain('credit report');
    expect(en).toContain('yes or no');
    const fr = creditConsentStatement('fr-CA', { dealership: 'Acme', destination: 'j•••@x.com' });
    expect(fr).toContain('dossier de crédit');
    expect(fr).toContain('oui ou non');
  });
});

describe('maskDestination', () => {
  it('shows only enough to recognize the address', () => {
    expect(maskDestination('SMS', '+15065551234')).toBe('•••-•••-1234');
    expect(maskDestination('EMAIL', 'jane@gmail.com')).toBe('j•••@gmail.com');
  });
});

describe('creditLinkMessage', () => {
  it('carries the link in the customer language', () => {
    const fr = creditLinkMessage('fr-CA', { dealership: 'Acme', url: 'https://x.test/apply' });
    expect(fr.body).toContain('https://x.test/apply');
    expect(fr.subject).toBe('Votre demande de crédit chez Acme');
  });
});
