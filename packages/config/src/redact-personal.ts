/**
 * Keys that hold a person's identity or contact details. Learning data keeps what happened,
 * never who it happened to (Stage 13.1).
 */
const PERSONAL_KEY =
  /^(first|last|full|given|family|customer)_?name$|^name$|e_?mail|phone|mobile|address|postal|zip|birth|licen[cs]e/i;

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
/** North American numbers, with or without +1, separators or brackets. */
const PHONE = /(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
/** Canadian postal codes (A1A 1A1). */
const POSTAL_CODE = /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/gi;
/** Card-like runs of 13–19 digits, spaces or dashes allowed. */
const CARD = /\b(?:\d[ -]?){12,18}\d\b/g;

/** Scrubs emails, phone numbers, postal codes and card numbers out of free text. */
export function redactPersonalText(text: string): string {
  return text
    .replace(EMAIL, '[EMAIL]')
    .replace(CARD, '[NUMBER]')
    .replace(PHONE, '[PHONE]')
    .replace(POSTAL_CODE, '[POSTAL_CODE]');
}

/**
 * Copies a JSON-like value with personal data removed: values under personal keys are replaced,
 * and every string is scrubbed with `redactPersonalText`. VINs, stock numbers and prices stay.
 * Credentials are `redactSecrets`'s job; apply both to anything stored for learning.
 */
export function redactPersonalData(value: unknown): unknown {
  if (typeof value === 'string') return redactPersonalText(value);
  if (Array.isArray(value)) return value.map(redactPersonalData);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      PERSONAL_KEY.test(key) && child !== null && child !== undefined
        ? '[REDACTED]'
        : redactPersonalData(child),
    ]),
  );
}
