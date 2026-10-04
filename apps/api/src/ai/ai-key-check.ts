import type { AIKeyCheck, AIProvider } from '@dealership/types';

/** Checks a key with a cheap call; tests replace it. Must never log or echo the key. */
export type AIKeyVerifier = (provider: AIProvider, apiKey: string) => Promise<AIKeyCheck>;

const bearer = (apiKey: string) => ({ Authorization: `Bearer ${apiKey}` });

/** Listing models is free on every provider; the key goes in a header, never the URL. */
const CHECKS: Record<
  AIProvider,
  (apiKey: string) => { url: string; headers: Record<string, string> }
> = {
  openai: (apiKey) => ({ url: 'https://api.openai.com/v1/models', headers: bearer(apiKey) }),
  anthropic: (apiKey) => ({
    url: 'https://api.anthropic.com/v1/models?limit=1',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
  }),
  groq: (apiKey) => ({ url: 'https://api.groq.com/openai/v1/models', headers: bearer(apiKey) }),
  google: (apiKey) => ({
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    headers: { 'x-goog-api-key': apiKey },
  }),
  mistral: (apiKey) => ({ url: 'https://api.mistral.ai/v1/models', headers: bearer(apiKey) }),
};

const TIMEOUT_MS = 10_000;

/**
 * The default verifier: a rejected key (400/401/403) is INVALID; an outage or a
 * network error is UNREACHABLE, so the key can still be saved and used.
 */
export async function checkAIKey(
  provider: AIProvider,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AIKeyCheck> {
  const { url, headers } = CHECKS[provider](apiKey);
  let response: Response;
  try {
    response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return 'UNREACHABLE';
  }
  if (response.ok) return 'VALID';
  return [400, 401, 403].includes(response.status) ? 'INVALID' : 'UNREACHABLE';
}
