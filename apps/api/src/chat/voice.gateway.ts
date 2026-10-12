import { HttpException, Inject, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { isEcho, speechPieces, type AIProviderKeys } from '@dealership/ai';
import type { ChatSession } from '@dealership/database';
import type { ChatMessage, Locale, VoiceServerEvent } from '@dealership/types';
import { milliseconds } from 'date-fns';
import type { IncomingMessage } from 'node:http';
import type { RawData, WebSocket } from 'ws';
import { AIKeysService } from '../ai/ai-keys.service.js';
import { Public } from '../auth/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConversationEventsService } from '../realtime/conversation-events.service.js';
import { sendChatMessageSchema } from './chat.schemas.js';
import { ChatSessionService } from './chat-session.service.js';
import { SPEECH_ENGINE, voiceAvailable, type SpeechEngine } from './voice.js';

/** One utterance: about a minute of Opus speech, with room to spare. */
export const MAX_UTTERANCE_BYTES = 2 * 1024 * 1024;
/** A call ends after this long; the customer can call again. */
export const MAX_CALL_MS = milliseconds({ minutes: 20 });
const AUDIO_TYPE = /^audio\/(webm|ogg|mp4|mpeg|wav|x-m4a)(;\s*codecs=[\w.]+)?$/i;

interface Call {
  origin?: string;
  session?: ChatSession;
  mimeType?: string;
  /** Transcribing or thinking: the next utterance waits for the reply. */
  busy: boolean;
  /** Bumped by each reply, interruption or hang-up: audio of an older reply stops. */
  speaking: number;
  /** The last replies read to the customer, to recognize them coming back through the microphone. */
  spoken: string[];
  closed: boolean;
  unsubscribe?: () => void;
  timer?: NodeJS.Timeout;
}

const asLocale = (locale: string): Locale => (locale === 'fr-CA' ? 'fr-CA' : 'en');
const toBuffer = (data: RawData): Buffer =>
  Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);

/**
 * Voice calls with the assistant from the widget (`/chat/voice`, ADR-0009). Each
 * binary frame is one thing the customer said: it is transcribed (Groq Whisper,
 * else OpenAI), then answered by the same turn as a typed message (guardrails,
 * history, handoff), marked as spoken. The reply goes back as text, then as audio
 * one sentence at a time; without a voice for its language, the browser reads it.
 */
@WebSocketGateway({ path: '/chat/voice', maxPayload: MAX_UTTERANCE_BYTES + 1024 })
@Public()
export class VoiceGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(VoiceGateway.name);
  private readonly calls = new WeakMap<WebSocket, Call>();

  constructor(
    private readonly sessions: ChatSessionService,
    private readonly prisma: PrismaService,
    private readonly events: ConversationEventsService,
    private readonly keys: AIKeysService,
    @Inject(SPEECH_ENGINE) private readonly speech: SpeechEngine,
  ) {}

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    this.calls.set(client, {
      origin: request.headers.origin,
      busy: false,
      speaking: 0,
      spoken: [],
      closed: false,
    });
    // JSON events go to the handlers below; audio arrives as binary frames.
    client.on('message', (data, isBinary) => {
      if (isBinary) void this.utterance(client, toBuffer(data));
    });
  }

  handleDisconnect(client: WebSocket): void {
    const call = this.calls.get(client);
    if (!call) return;
    call.closed = true;
    call.speaking++;
    call.unsubscribe?.();
    clearTimeout(call.timer);
  }

  @SubscribeMessage('auth')
  async auth(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() data: { token?: string; mimeType?: string },
  ) {
    const call = this.calls.get(client)!;
    try {
      if (!data?.mimeType || !AUDIO_TYPE.test(data.mimeType))
        return this.send(client, { event: 'error', data: { code: 'VALIDATION_FAILED' } });
      const session = await this.sessions.authenticate(data.token);
      await this.sessions.assertSocketOrigin(session.dealershipId, call.origin);
      if (!voiceAvailable(await this.keys.keysFor(session.dealershipId))) {
        this.send(client, { event: 'error', data: { code: 'VOICE_UNAVAILABLE' } });
        return client.close(4403, 'voice unavailable');
      }
      call.session = session;
      call.mimeType = data.mimeType;
      call.unsubscribe?.();
      // A staff member who takes the conversation over is heard on the call too.
      call.unsubscribe = await this.events.subscribe(session.dealershipId, (event) => {
        if (
          event.type === 'message.created' &&
          event.conversationId === session.conversationId &&
          event.message.role === 'HUMAN_AGENT'
        )
          void this.speak(client, call, { ...event.message, role: 'HUMAN_AGENT' }, true);
      });
      clearTimeout(call.timer);
      call.timer = setTimeout(() => {
        this.send(client, { event: 'ended', data: { reason: 'TIME_LIMIT' } });
        client.close(1000, 'time limit');
      }, MAX_CALL_MS);
      this.send(client, {
        event: 'ready',
        data: { conversationId: session.conversationId, locale: await this.localeOf(session) },
      });
    } catch (error) {
      this.fail(client, error);
      client.close(4401, 'unauthorized');
    }
  }

  /** The customer talked over the reply: the rest of its audio isn't sent. */
  @SubscribeMessage('interrupt')
  interrupt(@ConnectedSocket() client: WebSocket) {
    const call = this.calls.get(client);
    if (call) call.speaking++;
  }

  @SubscribeMessage('hangup')
  hangup(@ConnectedSocket() client: WebSocket) {
    client.close(1000, 'hangup');
  }

  private async utterance(client: WebSocket, audio: Buffer): Promise<void> {
    const call = this.calls.get(client);
    const session = call?.session;
    if (!call || !session || !call.mimeType)
      return this.send(client, { event: 'error', data: { code: 'CHAT_SESSION_INVALID' } });
    if (audio.byteLength > MAX_UTTERANCE_BYTES)
      return this.send(client, { event: 'error', data: { code: 'VALIDATION_FAILED' } });
    if (call.busy) return this.send(client, { event: 'error', data: { code: 'RATE_LIMITED' } });
    call.busy = true;
    call.speaking++;
    let reply: { message?: ChatMessage; handedOff: boolean } | undefined;
    try {
      // Counted before transcribing: every utterance costs a transcription.
      await this.sessions.countMessage(session);
      this.send(client, { event: 'status', data: { stage: 'thinking' } });
      const keys = await this.keys.keysFor(session.dealershipId);
      const heard = await this.transcribe(audio, call.mimeType, keys);
      if (heard === undefined)
        return this.send(client, { event: 'error', data: { code: 'VOICE_UNAVAILABLE' } });
      // The assistant's own voice, from the speakers: not the customer talking.
      if (isEcho(heard, call.spoken)) {
        this.logger.debug(
          `Ignored an echo of the assistant in conversation ${session.conversationId}`,
        );
        return this.send(client, { event: 'nothing-heard' });
      }
      const parsed = sendChatMessageSchema.safeParse({ content: heard });
      if (!parsed.success) return this.send(client, { event: 'nothing-heard' });
      const result = await this.sessions.send(
        session,
        parsed.data,
        (message) => this.send(client, { event: 'heard', data: message }),
        (progress) => this.send(client, { event: 'status', data: progress }),
        { spoken: true, counted: true },
      );
      reply = { message: result.reply, handedOff: result.handedOff };
    } catch (error) {
      return this.fail(client, error);
    } finally {
      call.busy = false;
    }
    if (reply.message) await this.speak(client, call, reply.message, reply.handedOff);
    else
      this.send(client, {
        event: 'reply',
        data: {
          handedOff: reply.handedOff,
          speech: 'browser',
          locale: await this.localeOf(session),
        },
      });
  }

  /** The text, or undefined when speech recognition failed. Empty when nothing was said. */
  private async transcribe(
    audio: Buffer,
    mimeType: string,
    keys: AIProviderKeys,
  ): Promise<string | undefined> {
    try {
      return (await this.speech.transcribe(new Uint8Array(audio), mimeType, keys)).text;
    } catch (error) {
      this.logger.warn(`Speech recognition failed: ${(error as Error).message}`);
      return undefined;
    }
  }

  /**
   * The reply as text, then its audio one sentence at a time. A newer reply, an
   * interruption or a hang-up stops it; a voice that fails hands the rest to the
   * browser.
   */
  private async speak(
    client: WebSocket,
    call: Call,
    message: ChatMessage,
    handedOff: boolean,
  ): Promise<void> {
    const session = call.session!;
    const turn = ++call.speaking;
    call.spoken = [...call.spoken.slice(-1), message.content];
    const locale = await this.localeOf(session);
    const keys = await this.keys.keysFor(session.dealershipId);
    if (!this.speech.canSpeak(locale, keys))
      return this.send(client, {
        event: 'reply',
        data: { message, handedOff, speech: 'browser', locale },
      });
    this.send(client, { event: 'reply', data: { message, handedOff, speech: 'audio', locale } });
    let index = 0;
    try {
      for await (const piece of this.speech.synthesize(message.content, locale, keys)) {
        if (call.speaking !== turn || call.closed) return;
        this.send(client, {
          event: 'audio',
          data: { replyId: message.id, index, text: piece.text, mimeType: piece.mimeType },
        });
        if (client.readyState === client.OPEN) client.send(piece.audio, { binary: true });
        index++;
      }
      this.send(client, { event: 'audio.end', data: { replyId: message.id } });
    } catch (error) {
      if (call.speaking !== turn || call.closed) return;
      this.logger.warn(`Speech synthesis failed: ${(error as Error).message}`);
      const rest = speechPieces(message.content).slice(index).join(' ');
      this.send(client, { event: 'audio.end', data: { replyId: message.id, rest } });
    }
  }

  private async localeOf(session: ChatSession): Promise<Locale> {
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: session.conversationId },
      select: { locale: true },
    });
    return asLocale(conversation.locale);
  }

  private fail(client: WebSocket, error: unknown): void {
    const response =
      error instanceof HttpException ? (error.getResponse() as { code?: string }) : undefined;
    if (!response?.code) this.logger.error('Voice socket error', error as Error);
    this.send(client, { event: 'error', data: { code: response?.code ?? 'UNKNOWN' } });
  }

  private send(client: WebSocket, message: VoiceServerEvent): void {
    if (client.readyState === client.OPEN) client.send(JSON.stringify(message));
  }
}
