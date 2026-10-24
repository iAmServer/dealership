import type { AgentChannel, AgentName } from './agent.js';
import type { PersonRef } from './listing.js';
import type { Locale } from './locale.js';
import type { VehicleCondition } from './inventory.js';

export type ConversationStatus = 'ACTIVE' | 'AWAITING_HUMAN' | 'HUMAN_ACTIVE' | 'CLOSED';
export type MessageRole = 'USER' | 'ASSISTANT' | 'SYSTEM' | 'TOOL' | 'HUMAN_AGENT';

/** A message as the customer sees it: never tool or system messages. */
export interface ChatMessage {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'HUMAN_AGENT';
  content: string;
  createdAt: string;
  /** Inventory vehicles the assistant's reply talks about, shown with their photos. */
  vehicles?: ChatVehicle[];
}

/** A vehicle card in the chat: from live inventory at the time of the reply (SPEC §20). */
export interface ChatVehicle {
  id: string;
  year: number;
  make: string;
  model: string;
  trim?: string;
  condition: VehicleCondition;
  price?: number;
  mileage?: number;
  /** Photo URLs; a path is on the web app that serves the widget. */
  images: string[];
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
  /** The customer panel: contact details and vehicles on file. */
  customerDetails?: ConversationCustomer;
  /** The inventory vehicle the customer was looking at, from the handoff summary. */
  vehicleOfInterest?: { id: string; year: number; make: string; model: string; trim?: string };
}

export interface ConversationCustomer {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  preferredLocale: Locale;
  vehicles: { id: string; year: number; make: string; model: string; trim?: string }[];
}

export interface StaffReplyRequest {
  content: string;
}

export interface AssignConversationRequest {
  /** `null` unassigns. */
  assignedUserId: string | null;
}

/**
 * Live events for one dealership, published by the API (Redis pub/sub) to the
 * staff dashboard and to the customer's chat widget (Stage 8.1).
 */
export type ConversationEvent =
  | {
      type: 'message.created';
      dealershipId: string;
      conversationId: string;
      message: ConversationMessage;
    }
  | { type: 'conversation.updated'; dealershipId: string; conversation: ConversationListItem };

/** WebSocket messages on `/staff/ws`, as `{ event, data }` JSON. */
export type StaffClientEvent = { event: 'auth'; data: { token: string } };

export type StaffServerEvent =
  | { event: 'ready'; data: { dealershipId: string } }
  | { event: 'conversation.updated'; data: ConversationListItem }
  | { event: 'message.created'; data: { conversationId: string; message: ConversationMessage } }
  | { event: 'error'; data: { code: string } };

/** What the widget's launcher offers: chat, a voice call with the assistant in the browser, or a choice. */
export type ChatWidgetMode = 'CHAT' | 'CALL' | 'ASK';
export type ChatWidgetPosition = 'RIGHT' | 'LEFT';

/** Settings → Web chat (`dealership:manage`). */
export interface ChatWidgetSettings {
  key: string;
  allowedOrigins: string[];
  enabled: boolean;
  mode: ChatWidgetMode;
  /** Calls can be answered: the dealership has a speech-to-text key (Groq or OpenAI). */
  voiceAvailable: boolean;
  /** `#rrggbb`. */
  color: string;
  position: ChatWidgetPosition;
}

export interface UpdateChatWidgetRequest {
  allowedOrigins?: string[];
  enabled?: boolean;
  mode?: ChatWidgetMode;
  color?: string;
  position?: ChatWidgetPosition;
}

/** What the embedded widget loads, publicly, before anyone chats: its look and what it offers. */
export interface ChatWidgetConfig {
  dealershipName: string;
  /** CHAT when calls can't be answered (no speech-to-text key), whatever was set. */
  mode: ChatWidgetMode;
  color: string;
  position: ChatWidgetPosition;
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
  /** A staff member wrote to the customer. */
  | { event: 'message'; data: ChatMessage }
  | { event: 'error'; data: { code: string } };

/**
 * A voice call with the assistant from the widget, on `/chat/voice` (ADR-0009):
 * `{ event, data }` JSON, plus binary frames. After `auth`, each binary frame from
 * the browser is one thing the customer said, in the `mimeType` given at `auth`.
 * The call is the chat's conversation: every turn is stored as a message.
 */
export type VoiceClientEvent =
  | { event: 'auth'; data: { token: string; mimeType: string } }
  /** The customer started talking over the reply: stop sending its audio. */
  | { event: 'interrupt' }
  | { event: 'hangup' };

export type VoiceServerEvent =
  | { event: 'ready'; data: { conversationId: string; locale: Locale } }
  /** What was understood, stored as the customer's message. */
  | { event: 'heard'; data: ChatMessage }
  /** Nothing intelligible was said: keep listening. */
  | { event: 'nothing-heard' }
  | { event: 'status'; data: ChatProgress }
  /**
   * The assistant's (or a staff member's) reply. With `speech: 'audio'`, `audio` events
   * follow, then `audio.end`; with `speech: 'browser'`, the browser reads it in `locale`.
   */
  | {
      event: 'reply';
      data: {
        message?: ChatMessage;
        handedOff: boolean;
        speech: 'audio' | 'browser';
        locale: Locale;
      };
    }
  /** One sentence of the reply; the next frame is its audio, in `mimeType`. */
  | { event: 'audio'; data: { replyId: string; index: number; text: string; mimeType: string } }
  /** The reply's audio is complete; `rest` is what the browser must read itself when a voice failed. */
  | { event: 'audio.end'; data: { replyId: string; rest?: string } }
  | { event: 'ended'; data: { reason: 'TIME_LIMIT' } }
  | { event: 'error'; data: { code: string } };
