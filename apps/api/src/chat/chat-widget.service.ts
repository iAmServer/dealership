import { BadRequestException, Injectable } from '@nestjs/common';
import type { ChatWidget } from '@dealership/database';
import type { ChatWidgetConfig, ChatWidgetSettings } from '@dealership/types';
import { randomBytes } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { AIKeysService } from '../ai/ai-keys.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateChatWidgetInput } from './chat.schemas.js';
import { voiceAvailable } from './voice.js';

const newKey = () => `wk_${randomBytes(18).toString('base64url')}`;

const toSettings = (widget: ChatWidget, voice: boolean): ChatWidgetSettings => ({
  key: widget.key,
  allowedOrigins: widget.allowedOrigins,
  enabled: widget.enabled,
  mode: widget.mode,
  voiceAvailable: voice,
  color: widget.color,
  position: widget.position,
});

/**
 * The dealership's web-chat widget: its public key, allowed websites, on/off
 * switch, and what visitors see (chat, call, or a choice; colour and position).
 */
@Injectable()
export class ChatWidgetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: AIKeysService,
  ) {}

  /** Created on first use, so every dealership has a key to embed. */
  async get(dealershipId: string): Promise<ChatWidgetSettings> {
    return toSettings(await this.row(dealershipId), await this.voice(dealershipId));
  }

  async update(dealershipId: string, input: UpdateChatWidgetInput): Promise<ChatWidgetSettings> {
    await this.row(dealershipId);
    const voice = await this.voice(dealershipId);
    if (input.mode && input.mode !== 'CHAT' && !voice)
      throw new BadRequestException(
        apiError('VOICE_UNAVAILABLE', 'Calls need a speech-to-text key', [
          { path: 'mode', message: 'Add a Groq or OpenAI key in Settings → AI to answer calls' },
        ]),
      );
    return toSettings(
      await this.prisma.chatWidget.update({ where: { dealershipId }, data: input }),
      voice,
    );
  }

  /** A new key; the old one stops working at once (existing sessions keep their conversations). */
  async rotate(dealershipId: string): Promise<ChatWidgetSettings> {
    await this.row(dealershipId);
    return toSettings(
      await this.prisma.chatWidget.update({ where: { dealershipId }, data: { key: newKey() } }),
      await this.voice(dealershipId),
    );
  }

  /**
   * What an embedded widget shows, by its public key: nothing private. When calls
   * can't be answered (no speech-to-text key), it offers chat whatever the mode. A
   * disabled widget is not found.
   */
  async config(key: string): Promise<ChatWidgetConfig> {
    const widget = await this.prisma.chatWidget.findUnique({
      where: { key },
      include: { dealership: { select: { name: true } } },
    });
    if (!widget?.enabled) throw notFound('Chat widget');
    const voice = widget.mode !== 'CHAT' && (await this.voice(widget.dealershipId));
    return {
      dealershipName: widget.dealership.name,
      mode: voice ? widget.mode : 'CHAT',
      color: widget.color,
      position: widget.position,
    };
  }

  private async voice(dealershipId: string): Promise<boolean> {
    return voiceAvailable(await this.keys.keysFor(dealershipId));
  }

  private row(dealershipId: string): Promise<ChatWidget> {
    return this.prisma.chatWidget.upsert({
      where: { dealershipId },
      create: { dealershipId, key: newKey() },
      update: {},
    });
  }
}
