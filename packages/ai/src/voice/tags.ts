/**
 * Orpheus vocal tags the voice agent may use (ADR-0011). Non-verbal tags such as
 * `[laughs]` stay off until they've been tried in the Groq playground.
 */
export const VOCAL_TAGS = [
  'cheerful',
  'playfully',
  'warmly',
  'professionally',
  'calmly',
  'reassuringly',
] as const;

const ALLOWED = new Set<string>(VOCAL_TAGS);
const TAG = /\[([^\]\n]{1,40})\]/g;
/** Sentences that must sound plain: numbers and the credit disclosure. */
const PLAIN = /\d|credit approval|approved credit/i;

const tidy = (text: string) =>
  text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,!?;:])/g, '$1')
    .trim();

/** The text without any `[...]` tag: for captions, saved messages and the CRM. */
export function stripTags(text: string): string {
  return tidy(text.replace(/[ \t]*\[[^\]\n]{1,40}\][ \t]*/g, ' '));
}

/**
 * The reply as Orpheus should read it: at most one allowed tag, at the start of a
 * sentence with no number or disclosure in it. Every other tag is removed.
 */
export function prepareSpeech(reply: string): string {
  const sentences = reply.split(/(?<=[.!?…])\s+/);
  let tagged = false;
  return tidy(
    sentences
      .map((sentence) => {
        const plain = stripTags(sentence);
        const lead = /^\s*\[([^\]\n]{1,40})\]/.exec(sentence);
        const tag = lead?.[1]?.trim().toLowerCase();
        if (tagged || !tag || !ALLOWED.has(tag) || PLAIN.test(plain)) return plain;
        tagged = true;
        return `[${tag}] ${plain}`;
      })
      .join(' '),
  );
}

/** Whether the text still holds a tag (for tests and logs). */
export const hasTags = (text: string): boolean => new RegExp(TAG.source).test(text);
