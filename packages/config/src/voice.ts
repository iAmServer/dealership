/** Voice calls over LiveKit (Stage 12.2, ADR-0011), shared by the API and the voice agent. */

/** The agent the API dispatches into a call's room; the worker registers under it. */
export const VOICE_AGENT_NAME = 'dealership-voice';

/** A call ends after this long; the customer can call again. */
export const MAX_CALL_MINUTES = 20;

/** Calls are English only until a French voice exists. */
export const VOICE_LOCALES = ['en'] as const;

export const VOICE_CALL_END_REASONS = [
  'HANGUP',
  'HANDOFF',
  'TIME_LIMIT',
  'STAFF_TOOK_OVER',
  'ERROR',
] as const;
export type VoiceCallEndReason = (typeof VOICE_CALL_END_REASONS)[number];
