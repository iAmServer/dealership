/**
 * Keyloop integration placeholder (SPEC §10, Phase 10).
 *
 * Nothing here describes the real Keyloop API. Endpoints, request and response
 * formats, authentication and capabilities are deliberately not modelled until
 * approved documentation and dealership access are available. The fields below
 * only mirror the placeholder environment variables in `.env.example`; which of
 * them are actually needed will be decided from that documentation.
 */
export interface KeyloopConfig {
  baseUrl?: string;
  clientId?: string;
  clientSecret?: string;
  apiKey?: string;
}
