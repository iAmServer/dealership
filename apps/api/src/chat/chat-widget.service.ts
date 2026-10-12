import { BadRequestException, Injectable } from '@nestjs/common';
import { normalizePhone } from '@dealership/config';
import type { ChatWidget } from '@dealership/database';
import type { ChatWidgetConfig, ChatWidgetSettings } from '@dealership/types';
import { randomBytes } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateChatWidgetInput } from './chat.schemas.js';

const newKey = () => `wk_${randomBytes(18).toString('base64url')}`;
type WidgetRow = ChatWidget & { dealership: { name: string; phone: string | null } };

const toSettings = (widget: WidgetRow): ChatWidgetSettings => ({
  key: widget.key,
  allowedOrigins: widget.allowedOrigins,
  enabled: widget.enabled,
  mode: widget.mode,
  callNumber: widget.callNumber ?? undefined,
  dealershipPhone: widget.dealership.phone ?? undefined,
  color: widget.color,
  position: widget.position,
});

/** The number the Call button dials: the widget's own, else the dealership's phone. */
const numberToCall = (widget: WidgetRow) =>
  widget.callNumber ??
  (widget.dealership.phone ? normalizePhone(widget.dealership.phone) : undefined);

const WITH_DEALERSHIP = { include: { dealership: { select: { name: true, phone: true } } } };

/**
 * The dealership's web-chat widget: its public key, allowed websites, on/off
 * switch, and what visitors see (chat, call, or a choice; colour and position).
 */
@Injectable()
export class ChatWidgetService {
  constructor(private readonly prisma: PrismaService) {}

  /** Created on first use, so every dealership has a key to embed. */
  async get(dealershipId: string): Promise<ChatWidgetSettings> {
    return toSettings(await this.row(dealershipId));
  }

  async update(dealershipId: string, input: UpdateChatWidgetInput): Promise<ChatWidgetSettings> {
    const current = await this.row(dealershipId);
    const next = { ...current, ...input };
    if (next.mode !== 'CHAT' && !numberToCall(next))
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Calling needs a phone number', [
          { path: 'callNumber', message: 'Add a number, or a phone to the dealership profile' },
        ]),
      );
    return toSettings(
      await this.prisma.chatWidget.update({
        where: { dealershipId },
        data: input,
        ...WITH_DEALERSHIP,
      }),
    );
  }

  /** A new key; the old one stops working at once (existing sessions keep their conversations). */
  async rotate(dealershipId: string): Promise<ChatWidgetSettings> {
    await this.row(dealershipId);
    return toSettings(
      await this.prisma.chatWidget.update({
        where: { dealershipId },
        data: { key: newKey() },
        ...WITH_DEALERSHIP,
      }),
    );
  }

  /**
   * What an embedded widget shows, by its public key: nothing private. Without a
   * number to call, it offers chat whatever the mode. A disabled widget is not found.
   */
  async config(key: string): Promise<ChatWidgetConfig> {
    const widget = await this.prisma.chatWidget.findUnique({ where: { key }, ...WITH_DEALERSHIP });
    if (!widget?.enabled) throw notFound('Chat widget');
    const callNumber = numberToCall(widget);
    return {
      dealershipName: widget.dealership.name,
      mode: callNumber ? widget.mode : 'CHAT',
      // Sent in chat mode too: the chat panel has a Call button.
      ...(callNumber && { callNumber }),
      color: widget.color,
      position: widget.position,
    };
  }

  private row(dealershipId: string): Promise<WidgetRow> {
    return this.prisma.chatWidget.upsert({
      where: { dealershipId },
      create: { dealershipId, key: newKey() },
      update: {},
      ...WITH_DEALERSHIP,
    });
  }
}
