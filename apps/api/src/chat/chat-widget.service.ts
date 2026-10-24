import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { livekitConfigured, type AIConfig, type ApiEnv } from '@dealership/config/node';
import type { ChatWidget } from '@dealership/database';
import type { ChatWidgetConfig, ChatWidgetSettings } from '@dealership/types';
import { randomBytes } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { AI_CONFIG } from '../ai/ai.tokens.js';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateChatWidgetInput } from './chat.schemas.js';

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
    @Inject(AI_CONFIG) private readonly ai: AIConfig,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  /** Created on first use, so every dealership has a key to embed. */
  async get(dealershipId: string): Promise<ChatWidgetSettings> {
    return toSettings(await this.row(dealershipId), this.voice());
  }

  async update(dealershipId: string, input: UpdateChatWidgetInput): Promise<ChatWidgetSettings> {
    await this.row(dealershipId);
    const voice = this.voice();
    if (input.mode && input.mode !== 'CHAT' && !voice)
      throw new BadRequestException(
        apiError('VOICE_UNAVAILABLE', 'Calls need LiveKit and a Groq key', [
          { path: 'mode', message: 'The platform has no LiveKit or Groq key to answer calls' },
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
      this.voice(),
    );
  }

  /**
   * What an embedded widget shows, by its public key: nothing private. When calls
   * can't be answered (no LiveKit or Groq key), it offers chat whatever the mode. A
   * disabled widget is not found.
   */
  async config(key: string): Promise<ChatWidgetConfig> {
    const widget = await this.prisma.chatWidget.findUnique({
      where: { key },
      include: { dealership: { select: { name: true } } },
    });
    if (!widget?.enabled) throw notFound('Chat widget');
    const voice = widget.mode !== 'CHAT' && this.voice();
    return {
      dealershipName: widget.dealership.name,
      mode: voice ? widget.mode : 'CHAT',
      color: widget.color,
      position: widget.position,
    };
  }

  /** Calls over LiveKit (ADR-0011) need LiveKit, the voice agent's secret and the Groq key. */
  private voice(): boolean {
    return livekitConfigured(this.env) && Boolean(this.ai.apiKey);
  }

  private row(dealershipId: string): Promise<ChatWidget> {
    return this.prisma.chatWidget.upsert({
      where: { dealershipId },
      create: { dealershipId, key: newKey() },
      update: {},
    });
  }
}
