import type { AgentChannel, AgentName } from './agent.js';
import type { PersonRef } from './listing.js';
import type { Locale } from './locale.js';

export type ConversationStatus = 'ACTIVE' | 'AWAITING_HUMAN' | 'HUMAN_ACTIVE' | 'CLOSED';
export type MessageRole = 'USER' | 'ASSISTANT' | 'SYSTEM' | 'TOOL' | 'HUMAN_AGENT';

/** A message as the customer sees it: never tool or system messages. */
export interface ChatMessage {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'HUMAN_AGENT';
  content: string;
  createdAt: string;
}

export interface StartChatRequest {
  /** The dealership's public widget key, embedded on its site. */
  widgetKey: string;
  /** The page or browser language; the conversation then follows the customer (SPEC §46). */
  locale?: Locale;
}

export interface StartChatResponse {
  /** Sent back as the `X-Chat-Session` header. Shown once; only a hash is stored. */
  sessionToken: string;
  conversationId: string;
  locale: Locale;
  dealershipName: string;
  expiresAt: string;
}

export interface SendChatMessageRequest {
  content: string;
}

/** Staff view of a conversation (SPEC §26). */
export interface ConversationListItem {
  id: string;
  channel: AgentChannel;
  status: ConversationStatus;
  locale: Locale;
  activeAgent?: AgentName;
  customer?: PersonRef;
  assignedUser?: PersonRef;
  lastMessageAt?: string;
  /** The latest customer or staff-visible message, shortened. */
  preview?: string;
  createdAt: string;
}

export interface ConversationMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
}

export interface ConversationDetail extends ConversationListItem {
  handoffReason?: string;
  handoffSummary?: unknown;
  messages: ConversationMessage[];
}

/** Settings → Web chat (`dealership:manage`). */
export interface ChatWidgetSettings {
  key: string;
  allowedOrigins: string[];
  enabled: boolean;
}

export interface UpdateChatWidgetRequest {
  allowedOrigins?: string[];
  enabled?: boolean;
}

export interface SendChatMessageResponse {
  message: ChatMessage;
  /** The assistant's answer; absent while staff handle the conversation. */
  reply?: ChatMessage;
  /** The conversation is now with a member of the team. */
  handedOff: boolean;
}

/** Progress while the assistant works, shown as "thinking…" / "checking…" (never the draft text). */
export interface ChatProgress {
  stage: 'thinking' | 'tool';
  tool?: string;
}

/**
 * WebSocket messages on `/chat/ws`, as `{ event, data }` JSON. The reply text is
 * streamed only after the guardrails have approved it (SPEC §28): a draft that
 * could be replaced is never shown to the customer.
 */
export type ChatClientEvent =
  { event: 'auth'; data: { token: string } } | { event: 'message'; data: SendChatMessageRequest };

export type ChatServerEvent =
  | { event: 'ready'; data: { conversationId: string; locale: Locale; messages: ChatMessage[] } }
  | { event: 'accepted'; data: ChatMessage }
  | { event: 'status'; data: ChatProgress }
  | { event: 'reply.delta'; data: { id: string; text: string } }
  | { event: 'reply'; data: { message?: ChatMessage; handedOff: boolean } }
  | { event: 'error'; data: { code: string } };
