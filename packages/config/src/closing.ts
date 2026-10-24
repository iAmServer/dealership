import type { CreditCheckChannel, Locale } from '@dealership/types';

/** Bumped whenever the statement's wording changes; stored with each consent. */
export const CREDIT_CONSENT_STATEMENT_VERSION = 1;

const STATEMENT: Record<Locale, string> = {
  en: "To start your credit application, I'll send a secure link from {dealership} to {destination}. Submitting the application authorizes {dealership} and its lenders to obtain your credit report. Do you authorize me to send it? Please answer yes or no.",
  'fr-CA':
    "Pour commencer votre demande de crédit, je vais envoyer un lien sécurisé de {dealership} à {destination}. En soumettant la demande, vous autorisez {dealership} et ses prêteurs à obtenir votre dossier de crédit. M'autorisez-vous à l'envoyer? Veuillez répondre oui ou non.",
};

/**
 * What the assistant must say, word for word, before a credit application link
 * is sent. Fixed text: dealerships can't edit it (Stage 5.3).
 */
export function creditConsentStatement(
  locale: Locale,
  vars: { dealership: string; destination: string },
): string {
  return STATEMENT[locale]
    .replaceAll('{dealership}', vars.dealership)
    .replaceAll('{destination}', vars.destination);
}

/** Lowercase, no accents, curly quotes straightened, single spaces: for comparing what was said. */
export function normalizeSpeech(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const AFFIRMATIVE = [
  'yes',
  'yeah',
  'yep',
  'yup',
  'sure',
  'ok',
  'okay',
  'i agree',
  'i authorize',
  'i authorise',
  'i consent',
  'go ahead',
  'please do',
  'oui',
  'ouais',
  "d'accord",
  'daccord',
  "j'accepte",
  "j'autorise",
  "j'y consens",
  'absolument',
  'bien sur',
  'allez-y',
  'certainement',
];
/** A clear no starts with one of these… */
const NO_WORDS = new Set(['no', 'nope', 'nah', 'non', 'jamais']);
/** …or is one of these refusals. */
const REFUSALS = [
  "i don't",
  'i dont',
  'i do not',
  'i refuse',
  "don't send",
  'dont send',
  'do not send',
  'not now',
  'je refuse',
  'pas maintenant',
  'pas pour le moment',
  'pas tout de suite',
];
/** "No problem" sounds like a no but isn't one; nor is it a clear yes. */
const NOT_A_NO = ['no problem', 'no worries', 'pas de probleme', 'pas de souci'];
/** Any of these left in a reply that isn't a clear no makes it unclear. */
const NEGATION = new Set([
  'no',
  'not',
  "don't",
  'dont',
  'never',
  'non',
  'pas',
  'ne',
  "n'",
  'jamais',
]);
const HESITATION = new Set([
  'but',
  'wait',
  'hold',
  'maybe',
  'other',
  'another',
  'different',
  'later',
  'first',
  'mais',
  'attends',
  'attendez',
  'peut-etre',
  'autre',
  'plus',
  'tard',
  'abord',
]);
const MAX_WORDS = 8;

/**
 * Whether a reply to the credit consent statement is a clear yes. Decided here,
 * server-side, never by the model: anything short of an unconditional yes is
 * `unclear`, and the customer is asked again.
 */
export function classifyConsentReply(text: string): 'yes' | 'no' | 'unclear' {
  const said = normalizeSpeech(text)
    .replace(/[^\p{L}\p{N}'?-]+/gu, ' ')
    .replace(/\?/g, ' ? ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = said.split(' ').filter((word) => word && word !== '?');
  if (!words.length || words.length > MAX_WORDS) return 'unclear';
  const phrase = words.join(' ');
  const startsWith = (options: string[]) =>
    options.some((option) => phrase === option || phrase.startsWith(`${option} `));
  if (startsWith(NOT_A_NO)) return 'unclear';
  if (NO_WORDS.has(words[0]!) || startsWith(REFUSALS)) return 'no';
  if (said.includes('?') || words.some((w) => NEGATION.has(w) || HESITATION.has(w)))
    return 'unclear';
  return startsWith(AFFIRMATIVE) ? 'yes' : 'unclear';
}

/** Enough of an address for the customer to recognize it, without reading it out in full. */
export function maskDestination(channel: CreditCheckChannel, value: string): string {
  if (channel === 'SMS') return `•••-•••-${value.replace(/\D/g, '').slice(-4)}`;
  const [local = '', domain = ''] = value.split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
}

const LINK_MESSAGE: Record<Locale, { subject: string; body: string }> = {
  en: {
    subject: 'Your credit application with {dealership}',
    body: 'Here is the secure credit application link you asked for from {dealership}: {url}',
  },
  'fr-CA': {
    subject: 'Votre demande de crédit chez {dealership}',
    body: 'Voici le lien sécurisé de demande de crédit que vous avez demandé à {dealership} : {url}',
  },
};

/** The message carrying the credit application link, in the customer's language. */
export function creditLinkMessage(
  locale: Locale,
  vars: { dealership: string; url: string },
): { subject: string; body: string } {
  const fill = (text: string) =>
    text.replaceAll('{dealership}', vars.dealership).replaceAll('{url}', vars.url);
  return { subject: fill(LINK_MESSAGE[locale].subject), body: fill(LINK_MESSAGE[locale].body) };
}
