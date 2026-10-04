import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { threadIdFor, type Orchestrator } from '@dealership/ai';
import { hasPermission } from '@dealership/config';
import type { ConversationStatus, Prisma, UserRole } from '@dealership/database';
import type { AgentMessage, AuthPrincipal, ConversationDetail } from '@dealership/types';
import { ORCHESTRATOR } from '../ai/ai.tokens.js';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConversationsService } from './conversations.service.js';

/**
 * The handoff inbox (Stage 8.1): staff take a conversation over, reply, assign it,
 * hand it back to the assistant or close it. Every change is published live to
 * the dashboard and, for replies, to the customer's chat.
 */
@Injectable()
export class ConversationInboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    @Inject(ORCHESTRATOR) private readonly orchestrator: Orchestrator,
  ) {}

  /** The current user takes the conversation: the assistant stops answering. */
  async takeOver(dealershipId: string, id: string, principal: AuthPrincipal) {
    await this.open(dealershipId, id);
    return this.update(dealershipId, id, {
      status: 'HUMAN_ACTIVE',
      assignedUserId: principal.userId,
    });
  }

  async assign(dealershipId: string, id: string, assignedUserId: string | null) {
    await this.open(dealershipId, id);
    if (assignedUserId) await this.assertCanHandle(dealershipId, assignedUserId);
    return this.update(dealershipId, id, { assignedUserId });
  }

  /** A staff reply. Replying takes the conversation over if no one has. */
  async reply(dealershipId: string, id: string, content: string, principal: AuthPrincipal) {
    const conversation = await this.open(dealershipId, id);
    const now = new Date();
    const message = await this.prisma.message.create({
      data: {
        dealershipId,
        conversationId: id,
        role: 'HUMAN_AGENT',
        content,
        metadata: { authorUserId: principal.userId },
        createdAt: now,
      },
    });
    return this.update(
      dealershipId,
      id,
      {
        status: 'HUMAN_ACTIVE',
        assignedUserId: conversation.assignedUserId ?? principal.userId,
        lastMessageAt: now,
      },
      [message],
    );
  }

  /**
   * The assistant answers again. What the customer and staff said meanwhile is
   * added to its memory first, so it continues the same conversation.
   */
  async handBack(dealershipId: string, id: string) {
    await this.open(dealershipId, id);
    await this.syncAssistantMemory(dealershipId, id);
    return this.update(dealershipId, id, { status: 'ACTIVE' });
  }

  async close(dealershipId: string, id: string) {
    await this.find(dealershipId, id);
    return this.update(dealershipId, id, { status: 'CLOSED' });
  }

  private async update(
    dealershipId: string,
    id: string,
    data: Prisma.ConversationUncheckedUpdateManyInput,
    messages: Parameters<ConversationsService['announce']>[2] = [],
  ): Promise<ConversationDetail> {
    await this.prisma.conversation.updateMany({ where: { id, dealershipId }, data });
    await this.conversations.announce(dealershipId, id, messages);
    return this.conversations.get(dealershipId, id);
  }

  private async find(dealershipId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, dealershipId },
      select: { status: true, assignedUserId: true },
    });
    if (!conversation) throw notFound('Conversation');
    return conversation;
  }

  /** Any conversation that isn't closed. */
  private async open(dealershipId: string, id: string) {
    const conversation = await this.find(dealershipId, id);
    if (conversation.status === ('CLOSED' satisfies ConversationStatus))
      throw new ConflictException(apiError('CONVERSATION_CLOSED', 'This conversation is closed'));
    return conversation;
  }

  /** Conversations go to active users of the same dealership who can read them. */
  private async assertCanHandle(dealershipId: string, userId: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, dealershipId, isActive: true },
      select: { role: true },
    });
    if (!user || !hasPermission(user.role as UserRole, 'conversations:read'))
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Conversations can only be assigned to active staff', [
          { path: 'assignedUserId', message: 'Not an active staff member of this dealership' },
        ]),
      );
  }

  private async syncAssistantMemory(dealershipId: string, id: string): Promise<void> {
    const config = { configurable: { thread_id: threadIdFor(dealershipId, id) } };
    const snapshot = await this.orchestrator.getState(config);
    const known = ((snapshot.values as { messages?: AgentMessage[] }).messages ?? []).at(-1);
    if (!known) return;
    const missed = await this.prisma.message.findMany({
      where: {
        dealershipId,
        conversationId: id,
        role: { in: ['USER', 'HUMAN_AGENT'] },
        createdAt: { gt: new Date(known.createdAt) },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!missed.length) return;
    await this.orchestrator.updateState(
      config,
      {
        messages: missed.map((m): AgentMessage => ({
          role: m.role === 'USER' ? 'user' : 'assistant',
          content: m.content,
          createdAt: m.createdAt.toISOString(),
        })),
      },
      'guardrails',
    );
  }
}
