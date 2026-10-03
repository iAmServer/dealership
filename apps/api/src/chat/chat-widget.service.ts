import { Injectable } from '@nestjs/common';
import type { ChatWidget } from '@dealership/database';
import type { ChatWidgetSettings } from '@dealership/types';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateChatWidgetInput } from './chat.schemas.js';

const newKey = () => `wk_${randomBytes(18).toString('base64url')}`;
const toSettings = ({ key, allowedOrigins, enabled }: ChatWidget): ChatWidgetSettings => ({
  key,
  allowedOrigins,
  enabled,
});

/** The dealership's web-chat widget: its public key, allowed websites, and on/off switch. */
@Injectable()
export class ChatWidgetService {
  constructor(private readonly prisma: PrismaService) {}

  /** Created on first use, so every dealership has a key to embed. */
  async get(dealershipId: string): Promise<ChatWidgetSettings> {
    const widget = await this.prisma.chatWidget.upsert({
      where: { dealershipId },
      create: { dealershipId, key: newKey() },
      update: {},
    });
    return toSettings(widget);
  }

  async update(dealershipId: string, input: UpdateChatWidgetInput): Promise<ChatWidgetSettings> {
    await this.get(dealershipId);
    return toSettings(
      await this.prisma.chatWidget.update({ where: { dealershipId }, data: input }),
    );
  }

  /** A new key; the old one stops working at once (existing sessions keep their conversations). */
  async rotate(dealershipId: string): Promise<ChatWidgetSettings> {
    await this.get(dealershipId);
    return toSettings(
      await this.prisma.chatWidget.update({ where: { dealershipId }, data: { key: newKey() } }),
    );
  }
}
