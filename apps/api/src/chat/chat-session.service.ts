import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ChatSession } from '@dealership/database';
import type {
  ChatMessage,
  ChatProgress,
  Locale,
  SendChatMessageResponse,
  StartChatResponse,
} from '@dealership/types';
import { createHash, randomBytes } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import {
  ConversationTurnService,
  type TurnOptions,
} from '../conversations/conversation-turn.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { CUSTOMER_VISIBLE_ROLES, toChatMessage } from './chat-mapping.js';
import type { SendChatMessageInput, StartChatInput } from './chat.schemas.js';
import { addMilliseconds, milliseconds } from 'date-fns';

/** Sliding: a session stays valid for a day after the visitor's last message. */
const SESSION_TTL_MS = milliseconds({ days: 1 });
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface SendOptions extends TurnOptions {
  /** Already counted against the rate limit (a call counts each utterance before transcribing it). */
  counted?: boolean;
}

export interface ChatRequestMeta {
  clientIp: string;
  origin?: string;
}

/**
 * Anonymous web-chat sessions (Stage 4.3). The dealership comes from the widget
 * key, never from the visitor; a session can only read and write its own
 * conversation.
 */
@Injectable()
export class ChatSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: ChatRateLimiter,
    private readonly turns: ConversationTurnService,
    private readonly conversations: ConversationsService,
  ) {}

  async start(input: StartChatInput, meta: ChatRequestMeta): Promise<StartChatResponse> {
    const widget = await this.prisma.chatWidget.findUnique({
      where: { key: input.widgetKey },
      include: { dealership: true },
    });
    // A disabled or unknown widget looks the same: nothing to chat with.
    if (!widget?.enabled)
      throw new NotFoundException(apiError('NOT_FOUND', 'Chat is not available'));
    const origin = meta.origin?.toLowerCase();
    if (widget.allowedOrigins.length && (!origin || !widget.allowedOrigins.includes(origin)))
      throw new ForbiddenException(
        apiError('AUTH_FORBIDDEN', 'Chat is not enabled on this website'),
      );
    await this.limiter.assertSessionAllowed(meta.clientIp);

    const { dealership } = widget;
    const locale: Locale = input.locale ?? (dealership.defaultLocale === 'fr-CA' ? 'fr-CA' : 'en');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = addMilliseconds(new Date(), SESSION_TTL_MS);
    const conversation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.conversation.create({
        data: { dealershipId: dealership.id, channel: 'WEB_CHAT', locale },
      });
      await tx.chatSession.create({
        data: {
          dealershipId: dealership.id,
          conversationId: created.id,
          tokenHash: hashToken(token),
          ipAddress: meta.clientIp,
          expiresAt,
        },
      });
      return created;
    });
    return {
      sessionToken: token,
      conversationId: conversation.id,
      locale,
      dealershipName: dealership.name,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** The session for a token, or 401: unknown, expired, or its conversation was deleted. */
  async authenticate(token: string | undefined): Promise<ChatSession> {
    const session = token
      ? await this.prisma.chatSession.findUnique({ where: { tokenHash: hashToken(token) } })
      : null;
    if (!session || session.expiresAt <= new Date())
      throw new UnauthorizedException(
        apiError('CHAT_SESSION_INVALID', 'Chat session is invalid or has expired'),
      );
    return session;
  }

  /** One more message from this session, or 429 when it sends too many. */
  countMessage(session: ChatSession): Promise<void> {
    return this.limiter.assertMessageAllowed(session.id);
  }

  /** A socket opened from another website than the widget's allowed ones is refused, like starting a chat. */
  async assertSocketOrigin(dealershipId: string, origin: string | undefined): Promise<void> {
    const widget = await this.prisma.chatWidget.findUnique({ where: { dealershipId } });
    const allowed = widget?.allowedOrigins ?? [];
    if (
      !widget?.enabled ||
      (allowed.length && (!origin || !allowed.includes(origin.toLowerCase())))
    )
      throw new ForbiddenException(apiError('AUTH_FORBIDDEN', 'Chat is not enabled here'));
  }

  async transcript(session: ChatSession): Promise<ChatMessage[]> {
    const rows = await this.prisma.message.findMany({
      where: {
        dealershipId: session.dealershipId,
        conversationId: session.conversationId,
        role: { in: [...CUSTOMER_VISIBLE_ROLES] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toChatMessage);
  }

  /** Stores the visitor's message, then lets the assistant answer it (unless staff have the conversation). */
  async send(
    session: ChatSession,
    input: SendChatMessageInput,
    onAccepted?: (message: ChatMessage) => void,
    onProgress?: (progress: ChatProgress) => void,
    options: SendOptions = {},
  ): Promise<SendChatMessageResponse> {
    if (!options.counted) await this.countMessage(session);
    const { dealershipId, conversationId } = session;
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, dealershipId },
      select: { status: true },
    });
    if (!conversation || conversation.status === 'CLOSED')
      throw new ConflictException(apiError('CONFLICT', 'This conversation is closed'));
    const now = new Date();
    const [message] = await this.prisma.$transaction([
      this.prisma.message.create({
        data: { dealershipId, conversationId, role: 'USER', content: input.content },
      }),
      this.prisma.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: now },
      }),
      this.prisma.chatSession.update({
        where: { id: session.id },
        data: { lastSeenAt: now, expiresAt: addMilliseconds(now, SESSION_TTL_MS) },
      }),
    ]);
    onAccepted?.(toChatMessage(message));
    // Staff see the customer's message at once, even while the assistant is still thinking.
    await this.conversations.announce(dealershipId, conversationId, [message]);
    const turn = await this.turns.respond(
      dealershipId,
      conversationId,
      input.content,
      onProgress,
      options,
    );
    return { message: toChatMessage(message), ...turn };
  }
}
