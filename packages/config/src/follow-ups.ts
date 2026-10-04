import type {
  FollowUpTemplate,
  FollowUpTemplates,
  FollowUpTrigger,
  FollowUpVariables,
  Locale,
} from '@dealership/types';

export const FOLLOW_UP_TRIGGERS = [
  'NEW_LEAD',
  'TEST_DRIVE_COMPLETED',
  'QUOTE_REQUESTED',
  'NO_RESPONSE',
  'APPOINTMENT_REMINDER',
] as const satisfies readonly FollowUpTrigger[];

/** Rules start off; each dealership turns on what it wants (Settings → Follow-ups). */
export const DEFAULT_FOLLOW_UP_RULES: Record<
  FollowUpTrigger,
  { delayMinutes: number; maxAttempts: number }
> = {
  NEW_LEAD: { delayMinutes: 60, maxAttempts: 2 },
  TEST_DRIVE_COMPLETED: { delayMinutes: 24 * 60, maxAttempts: 1 },
  QUOTE_REQUESTED: { delayMinutes: 30, maxAttempts: 2 },
  NO_RESPONSE: { delayMinutes: 24 * 60, maxAttempts: 1 },
  /** Before the appointment, not after the trigger. */
  APPOINTMENT_REMINDER: { delayMinutes: 24 * 60, maxAttempts: 1 },
};

/** A reminder is about one appointment; the others repeat while the customer hasn't responded. */
export const REPEATING_TRIGGERS: ReadonlySet<FollowUpTrigger> = new Set([
  'NEW_LEAD',
  'QUOTE_REQUESTED',
  'NO_RESPONSE',
  'TEST_DRIVE_COMPLETED',
]);

/** Short enough for one or two SMS segments; ends with the opt-out instruction (CASL). */
export const DEFAULT_FOLLOW_UP_TEMPLATES: Record<
  FollowUpTrigger,
  Record<Locale, FollowUpTemplate>
> = {
  NEW_LEAD: {
    en: {
      subject: 'Thanks for your interest, {firstName}',
      body: 'Hi {firstName}, thanks for reaching out to {dealershipName}. Would you like to book a visit or a test drive? Reply STOP to opt out.',
    },
    'fr-CA': {
      subject: 'Merci de votre intérêt, {firstName}',
      body: 'Bonjour {firstName}, merci d’avoir communiqué avec {dealershipName}. Voulez-vous prendre rendez-vous pour une visite ou un essai routier? Répondez ARRÊT pour vous désabonner.',
    },
  },
  TEST_DRIVE_COMPLETED: {
    en: {
      subject: 'How was your test drive?',
      body: 'Hi {firstName}, thanks for test driving the {vehicle} at {dealershipName}. Any questions we can answer? Reply STOP to opt out.',
    },
    'fr-CA': {
      subject: 'Comment s’est passé votre essai routier?',
      body: 'Bonjour {firstName}, merci d’avoir essayé le {vehicle} chez {dealershipName}. Avez-vous des questions? Répondez ARRÊT pour vous désabonner.',
    },
  },
  QUOTE_REQUESTED: {
    en: {
      subject: 'Your quote request',
      body: 'Hi {firstName}, our sales team at {dealershipName} received your quote request and will be in touch shortly. Reply STOP to opt out.',
    },
    'fr-CA': {
      subject: 'Votre demande de soumission',
      body: 'Bonjour {firstName}, l’équipe des ventes de {dealershipName} a bien reçu votre demande de soumission et vous contactera sous peu. Répondez ARRÊT pour vous désabonner.',
    },
  },
  NO_RESPONSE: {
    en: {
      subject: 'Still looking?',
      body: 'Hi {firstName}, it’s {dealershipName}. We’re here if you have more questions. Reply STOP to opt out.',
    },
    'fr-CA': {
      subject: 'Toujours à la recherche?',
      body: 'Bonjour {firstName}, ici {dealershipName}. Nous sommes là si vous avez d’autres questions. Répondez ARRÊT pour vous désabonner.',
    },
  },
  APPOINTMENT_REMINDER: {
    en: {
      subject: 'Appointment reminder',
      body: 'Hi {firstName}, a reminder of your appointment at {dealershipName} on {appointmentTime}. Reply STOP to opt out.',
    },
    'fr-CA': {
      subject: 'Rappel de rendez-vous',
      body: 'Bonjour {firstName}, rappel de votre rendez-vous chez {dealershipName} le {appointmentTime}. Répondez ARRÊT pour vous désabonner.',
    },
  },
};

export const TEMPLATE_VARIABLES = [
  'firstName',
  'dealershipName',
  'vehicle',
  'appointmentTime',
] as const;

/**
 * The template for the customer's language: the dealership's own set when it has
 * one, else the defaults. Undefined when a custom set lacks that language, which
 * blocks the send instead of falling back to another language (SPEC §46).
 */
export function followUpTemplate(
  trigger: FollowUpTrigger,
  custom: FollowUpTemplates | null | undefined,
  locale: Locale,
): FollowUpTemplate | undefined {
  return custom ? custom[locale] : DEFAULT_FOLLOW_UP_TEMPLATES[trigger][locale];
}

/** Fills `{name}` placeholders; a placeholder with no value renders as empty and is trimmed. */
export function renderTemplate(text: string, variables: FollowUpVariables): string {
  return text
    .replace(/\{(\w+)\}/g, (_, name: string) =>
      String((variables as unknown as Record<string, string | undefined>)[name] ?? ''),
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Placeholders a custom template uses that don't exist; saving such a template is refused. */
export function unknownPlaceholders(text: string): string[] {
  const known = new Set<string>(TEMPLATE_VARIABLES);
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).filter((name) => !known.has(name));
}
