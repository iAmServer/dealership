import type { ToolResult } from './agent.js';

/** What the widget gets to join a call's LiveKit room (Stage 12.2, ADR-0011). */
export interface StartVoiceCallResponse {
  callId: string;
  /** The LiveKit server, e.g. `wss://project.livekit.cloud`. */
  url: string;
  /** Joins this room only. */
  token: string;
  maxMinutes: number;
}

/** A tool the voice model may call: name, description and JSON Schema parameters. */
export interface VoiceToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** One earlier message of the conversation, so a call that starts mid-chat has its context. */
export interface VoiceHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** What the voice agent starts a call with (internal API). */
export interface VoiceCallContext {
  callId: string;
  conversationId: string;
  /** The rendered voice prompt (`agent.voice`). */
  instructions: string;
  promptVersion: string;
  /** Said first, before the caller speaks. */
  greeting: string;
  history: VoiceHistoryMessage[];
  tools: VoiceToolSpec[];
  maxMinutes: number;
  /** A person has the conversation: the agent says goodbye and ends the call. */
  handedOff: boolean;
}

/** A tool call's result for the voice model, and what to say. */
export interface VoiceToolResponse {
  /** The voice view: fewer options, no VINs or links. */
  result: ToolResult;
  /** A sentence built from the result, said as given. */
  speak?: string;
  /** The call was handed to a person: say goodbye and end it. */
  handedOff: boolean;
}

export interface VoiceTurnResponse {
  /** A person has the conversation now. */
  handedOff: boolean;
  /** The caller hit the chat's message limit: end the call politely. */
  limited: boolean;
}
