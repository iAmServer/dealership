/**
 * Stable error codes returned by the API. Clients translate these into the
 * user's language instead of showing server messages (SPEC §46).
 */
export type ApiErrorCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_UNAUTHENTICATED'
  | 'AUTH_REFRESH_INVALID'
  | 'AUTH_FORBIDDEN'
  | 'TENANT_REQUIRED'
  | 'NOT_FOUND'
  /** The lead can't move from its current status to the requested one. */
  | 'LEAD_INVALID_TRANSITION'
  /** The service request can't move from its current status to the requested one. */
  | 'SERVICE_REQUEST_INVALID_TRANSITION'
  /** An upload is bigger than the limit. */
  | 'FILE_TOO_LARGE'
  /** An upload's type isn't supported for this knowledge source. */
  | 'UNSUPPORTED_FILE'
  /** The vector store (Pinecone) couldn't be reached. */
  | 'KNOWLEDGE_UNAVAILABLE'
  /** The chosen AI provider has no API key on this platform. */
  | 'AI_PROVIDER_UNAVAILABLE'
  /** Voice calls can't be answered: no speech-to-text key, or speech recognition failed. */
  | 'VOICE_UNAVAILABLE'
  /** The integration can't be used yet (gated on partner access, or switched off). */
  | 'INTEGRATION_UNAVAILABLE'
  /** The provider rejected a dealership's API key when it was saved. */
  | 'AI_KEY_INVALID'
  /** Secrets can't be stored: the platform has no master key configured. */
  | 'SECRETS_UNAVAILABLE'
  /** The request conflicts with existing data, e.g. a duplicate VIN or a booked slot. */
  | 'CONFLICT'
  /** The web-chat session token is missing, unknown or expired; start a new chat. */
  | 'CHAT_SESSION_INVALID'
  /** The conversation is closed: no more messages or changes. */
  | 'CONVERSATION_CLOSED'
  /** Inventory comes from the dealership's DMS and can't be edited here. */
  | 'INVENTORY_MANAGED_EXTERNALLY'
  /** The dealership's DMS/CRM integration is switched off or unreachable. */
  | 'PROVIDER_UNAVAILABLE'
  /** The dealership's integration doesn't support this yet. */
  | 'NOT_IMPLEMENTED'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED';

export interface ApiError {
  code: ApiErrorCode;
  /** English, for logs and developers. Not for display. */
  message: string;
  details?: unknown;
}
