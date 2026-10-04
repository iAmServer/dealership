/** Credentials and payment data (SPEC §31: never log credentials). */
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|api_?key|card|cvv|credential/i;

/** Copies a JSON-like value, replacing anything under a secret-looking key. */
export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      SECRET_KEY.test(key) ? '[REDACTED]' : redactSecrets(child),
    ]),
  );
}
