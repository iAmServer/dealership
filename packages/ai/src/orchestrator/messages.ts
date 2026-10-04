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
  /** Replaces a reply that sounded like a diagnosis (SPEC §14). */
  inspectionFallback: {
    en: "I can't say for sure what's causing that without an inspection, but our service team can take a look. Would you like me to connect you with a service advisor?",
    'fr-CA':
      'Je ne peux pas dire avec certitude ce qui cause cela sans une inspection, mais notre équipe du service peut vérifier votre véhicule. Voulez-vous que je vous mette en contact avec un conseiller au service?',
  },
  unavailable: {
    en: 'Thanks for your message! Our team will get back to you shortly.',
    'fr-CA': 'Merci de votre message! Notre équipe vous répondra sous peu.',
  },
} as const;

export type FixedMessage = keyof typeof MESSAGES;

export const fixedMessage = (key: FixedMessage, locale: Locale): string => MESSAGES[key][locale];
