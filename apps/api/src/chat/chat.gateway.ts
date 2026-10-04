import { HttpException, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { ChatSession } from '@dealership/database';
import type { ChatServerEvent, Locale } from '@dealership/types';
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { Public } from '../auth/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConversationEventsService } from '../realtime/conversation-events.service.js';
import { sendChatMessageSchema } from './chat.schemas.js';
import { ChatSessionService } from './chat-session.service.js';

interface Connection {
  origin?: string;
  session?: ChatSession;
  busy: boolean;
  /** Stops forwarding staff replies to this socket. */
  unsubscribe?: () => void;
}

/** Words per streamed chunk, and the pause between chunks. */
const CHUNK_WORDS = 4;
const CHUNK_DELAY_MS = 25;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Live web chat for the widget (`/chat/ws`). The visitor authenticates with its
 * session token, then each message gets progress events and the reply, and
 * staff replies arrive as `message` events. The
 * reply text is released in chunks only after the guardrails approved it, so a
 * draft that gets replaced is never shown (SPEC §28).
 */
@WebSocketGateway({ path: '/chat/ws' })
@Public()
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatGateway.name);
  private readonly connections = new WeakMap<WebSocket, Connection>();

  constructor(
    private readonly sessions: ChatSessionService,
    private readonly prisma: PrismaService,
    private readonly events: ConversationEventsService,
  ) {}

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    this.connections.set(client, { origin: request.headers.origin, busy: false });
  }

  handleDisconnect(client: WebSocket): void {
    this.connections.get(client)?.unsubscribe?.();
  }

  @SubscribeMessage('auth')
  async auth(@ConnectedSocket() client: WebSocket, @MessageBody() data: { token?: string }) {
    const connection = this.connections.get(client)!;
    try {
      const session = await this.sessions.authenticate(data?.token);
      await this.assertOrigin(session.dealershipId, connection.origin);
      connection.session = session;
      connection.unsubscribe?.();
      connection.unsubscribe = await this.events.subscribe(session.dealershipId, (event) => {
        // Only staff replies in this visitor's own conversation (SPEC §26).
        if (
          event.type === 'message.created' &&
          event.conversationId === session.conversationId &&
          event.message.role === 'HUMAN_AGENT'
        )
          this.send(client, {
            event: 'message',
            data: { ...event.message, role: 'HUMAN_AGENT' },
          });
      });
      const conversation = await this.prisma.conversation.findUniqueOrThrow({
        where: { id: session.conversationId },
        select: { locale: true },
      });
      this.send(client, {
        event: 'ready',
        data: {
          conversationId: session.conversationId,
          locale: conversation.locale as Locale,
          messages: await this.sessions.transcript(session),
        },
      });
    } catch (error) {
      this.fail(client, error);
      client.close(4401, 'unauthorized');
    }
  }

  @SubscribeMessage('message')
  async message(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown) {
    const connection = this.connections.get(client);
    if (!connection?.session)
      return this.send(client, { event: 'error', data: { code: 'CHAT_SESSION_INVALID' } });
    const parsed = sendChatMessageSchema.safeParse(data);
    if (!parsed.success)
      return this.send(client, { event: 'error', data: { code: 'VALIDATION_FAILED' } });
    // One turn at a time per connection, so replies never interleave.
    if (connection.busy)
      return this.send(client, { event: 'error', data: { code: 'RATE_LIMITED' } });
    connection.busy = true;
    try {
      const result = await this.sessions.send(
        connection.session,
        parsed.data,
        (message) => this.send(client, { event: 'accepted', data: message }),
        (progress) => this.send(client, { event: 'status', data: progress }),
      );
      if (result.reply) await this.stream(client, result.reply.id, result.reply.content);
      this.send(client, {
        event: 'reply',
        data: { message: result.reply, handedOff: result.handedOff },
      });
    } catch (error) {
      this.fail(client, error);
    } finally {
      connection.busy = false;
    }
  }

  /** Same rule as starting a chat: the widget's allowed websites, if any. */
  private async assertOrigin(dealershipId: string, origin: string | undefined): Promise<void> {
    const widget = await this.prisma.chatWidget.findUnique({ where: { dealershipId } });
    const allowed = widget?.allowedOrigins ?? [];
    if (
      !widget?.enabled ||
      (allowed.length && (!origin || !allowed.includes(origin.toLowerCase())))
    )
      throw new HttpException({ code: 'AUTH_FORBIDDEN', message: 'Chat is not enabled here' }, 403);
  }

  private async stream(client: WebSocket, id: string, text: string): Promise<void> {
    const words = text.split(/(?<=\s)/);
    for (let i = 0; i < words.length; i += CHUNK_WORDS) {
      this.send(client, {
        event: 'reply.delta',
        data: { id, text: words.slice(i, i + CHUNK_WORDS).join('') },
      });
      await sleep(CHUNK_DELAY_MS);
    }
  }

  private fail(client: WebSocket, error: unknown): void {
    const response =
      error instanceof HttpException ? (error.getResponse() as { code?: string }) : undefined;
    if (!response?.code) this.logger.error('Chat socket error', error as Error);
    this.send(client, { event: 'error', data: { code: response?.code ?? 'UNKNOWN' } });
  }

  private send(client: WebSocket, message: ChatServerEvent): void {
    if (client.readyState === client.OPEN) client.send(JSON.stringify(message));
  }
}
