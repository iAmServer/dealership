import type { Locale } from '@dealership/types';

/**
 * Fixed customer-facing messages, written in both languages rather than
 * generated, so they are always correct even when the model is unavailable.
 */
const MESSAGES = {
  handoff: {
    en: "I'm connecting you with a member of our team. Someone will follow up with you shortly.",
    'fr-CA':
      'Je vous mets en contact avec un membre de notre équipe. Quelqu’un communiquera avec vous sous peu.',
  },
  guardrailFallback: {
    en: "I'm sorry, I can't confirm that right now. I can connect you with a member of our team who can help.",
    'fr-CA':
      'Désolé, je ne peux pas confirmer cela pour le moment. Je peux vous mettre en contact avec un membre de notre équipe.',
  },
  unavailable: {
    en: 'Thanks for your message! Our team will get back to you shortly.',
    'fr-CA': 'Merci de votre message! Notre équipe vous répondra sous peu.',
  },
} as const;

export type FixedMessage = keyof typeof MESSAGES;

export const fixedMessage = (key: FixedMessage, locale: Locale): string => MESSAGES[key][locale];
