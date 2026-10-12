import type { Locale } from '@dealership/types';
import { detectLanguage } from '../rag/language/detect-language.js';

/** Words common in short chat messages, where document-style detection has too little to go on.
 * Words shared by both ("ok", "super", model names) are deliberately left out. */
const FRENCH_CHAT = new Set(
  "bonjour bonsoir salut allo allô merci oui je j suis peux pouvez voudrais aimerais combien quand quel quelle quels est-ce avez vous votre essai rendez-vous voiture auto char véhicule prix bien parfait svp stp c'est quoi taux peux-tu quelqu'un parler cherche genre pas cher aux deux semaines vus berline mise fonds échange versement le la les un une des du et pour avec mon ma mes ben pis ça cava slt bjr mrc".split(
    ' ',
  ),
);
const ENGLISH_CHAT = new Set(
  "hi hello hey thanks thank yes yeah please i im i'm can could would like want how much when what which do does have you your test drive car price appointment great".split(
    ' ',
  ),
);

/**
 * The language of one chat message, or undefined when it can't tell (e.g. "ok",
 * a VIN, an emoji). Uses the document detector for longer text and a chat
 * vocabulary for short messages.
 */
export function detectMessageLanguage(text: string): Locale | undefined {
  const fromText = detectLanguage(text);
  if (fromText) return fromText;
  const words = text
    .toLowerCase()
    .normalize('NFC')
    .split(/[^a-zàâçéèêëîïôûùüÿœæ'-]+/)
    .filter(Boolean);
  let french = (text.match(/[àâçéèêëîïôûùœ]/gi) ?? []).length > 0 ? 1 : 0;
  let english = 0;
  for (const word of words) {
    // Greetings typed fast: "Bonjuor", "bonjou", "bonjoure".
    if (FRENCH_CHAT.has(word) || word.startsWith('bonj')) french++;
    if (ENGLISH_CHAT.has(word)) english++;
  }
  if (french > english && french >= 1) return 'fr-CA';
  if (english > french && english >= 1) return 'en';
  return undefined;
}

export interface LocaleInput {
  /** The conversation's language so far; undefined before the first message. */
  current?: Locale;
  message: string;
  /** The page or browser language, else the dealership default. */
  fallback: Locale;
}

/**
 * The language to reply in (SPEC §46): detected on the first message, then it
 * follows the customer whenever a message is clearly in the other language.
 * Messages that can't be told apart keep the current language.
 */
export function resolveConversationLocale({ current, message, fallback }: LocaleInput): Locale {
  return detectMessageLanguage(message) ?? current ?? fallback;
}
