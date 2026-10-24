import { ForbiddenException, Injectable } from '@nestjs/common';
import { redactPersonalText } from '@dealership/config';
import type { AuthPrincipal, MessageFeedback } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { FeedbackInput } from './learning.schemas.js';
import { toFeedback } from './learning-mapping.js';

/**
 * Staff ratings of assistant replies (Stage 13.1). One per reply and person: saving again
 * replaces it. The learning scan turns "not helpful" ratings into signals.
 */
@Injectable()
export class FeedbackService {
  constructor(private readonly prisma: PrismaService) {}

  /** Only an assistant reply in this dealership's conversation can be rated; anything else is 404. */
  private async reply(dealershipId: string, conversationId: string, messageId: string) {
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, dealershipId, conversationId, role: 'ASSISTANT' },
      select: { id: true },
    });
    if (!message) throw notFound('Message');
    return message;
  }

  /** A SUPER_ADMIN belongs to no dealership, so has no rating to give inside one. */
  private staffOf(dealershipId: string, principal: AuthPrincipal): string {
    if (principal.dealershipId !== dealershipId)
      throw new ForbiddenException(
        apiError('AUTH_FORBIDDEN', "Only the dealership's own staff rate replies"),
      );
    return principal.userId;
  }

  async save(
    dealershipId: string,
    conversationId: string,
    messageId: string,
    principal: AuthPrincipal,
    input: FeedbackInput,
  ): Promise<MessageFeedback> {
    const userId = this.staffOf(dealershipId, principal);
    await this.reply(dealershipId, conversationId, messageId);
    const data = {
      rating: input.rating,
      // Reasons explain a bad rating; a helpful one keeps none.
      reasons: input.rating === 'NOT_HELPFUL' ? input.reasons : [],
      comment: input.comment ? redactPersonalText(input.comment) : null,
    };
    const row = await this.prisma.messageFeedback.upsert({
      where: { dealershipId_messageId_userId: { dealershipId, messageId, userId } },
      create: { dealershipId, messageId, userId, ...data },
      update: data,
    });
    return toFeedback(row);
  }

  async remove(
    dealershipId: string,
    conversationId: string,
    messageId: string,
    principal: AuthPrincipal,
  ): Promise<void> {
    const userId = this.staffOf(dealershipId, principal);
    await this.reply(dealershipId, conversationId, messageId);
    await this.prisma.messageFeedback.deleteMany({ where: { dealershipId, messageId, userId } });
  }

  /** The caller's ratings in one conversation, by message id. */
  async mine(
    dealershipId: string,
    conversationId: string,
    principal: AuthPrincipal,
  ): Promise<Record<string, MessageFeedback>> {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, dealershipId },
      select: { id: true },
    });
    if (!conversation) throw notFound('Conversation');
    const rows = await this.prisma.messageFeedback.findMany({
      where: { dealershipId, userId: principal.userId, message: { conversationId } },
    });
    return Object.fromEntries(rows.map((row) => [row.messageId, toFeedback(row)]));
  }
}
