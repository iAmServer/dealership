import { describe, expect, it } from 'vitest';
import { continuesConversation, parseIntent } from './graph.js';
import { parseReceptionTopic } from './reception.js';

describe('routing', () => {
  it('reads every intent, and defaults to reception', () => {
    expect(parseIntent('FINANCE')).toBe('FINANCE');
    expect(parseIntent('Intent: service.')).toBe('SERVICE');
    expect(parseIntent('no idea')).toBe('RECEPTION');
  });

  it('keeps short sales or service follow-ups with the same agent, in both languages', () => {
    for (const message of [
      'Yes please',
      'Tuesday at 10 works',
      '10:30am',
      'marie@example.com',
      '506-555-0111',
      'Oui, parfait',
      'Mardi à 10 h',
      'Demain matin?',
    ])
      expect(continuesConversation('SALES', message), message).toBe(true);
  });

  it('classifies new topics and long messages afresh', () => {
    expect(continuesConversation('RECEPTION', 'Yes please')).toBe(false);
    expect(continuesConversation(undefined, 'Yes please')).toBe(false);
    expect(continuesConversation('SALES', 'What time do you close?')).toBe(false);
    expect(continuesConversation('SERVICE', `Yes, ${'and also something else '.repeat(6)}`)).toBe(
      false,
    );
  });

  it('reads the reception topic, falling back to OTHER', () => {
    expect(parseReceptionTopic('{"topic": "KNOWLEDGE"}')).toBe('KNOWLEDGE');
    expect(parseReceptionTopic('{"topic": "WEATHER"}')).toBe('OTHER');
    expect(parseReceptionTopic('not json')).toBe('OTHER');
  });
});
