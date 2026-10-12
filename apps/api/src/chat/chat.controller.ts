import { Body, Controller, Get, Headers, HttpCode, Post, Query, Req } from '@nestjs/common';
import type {
  ChatMessage,
  ChatWidgetConfig,
  SendChatMessageResponse,
  StartChatResponse,
} from '@dealership/types';
import type { Request } from 'express';
import { NotAudited } from '../audit/audited.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  sendChatMessageSchema,
  startChatSchema,
  widgetConfigQuerySchema,
  type SendChatMessageInput,
  type StartChatInput,
} from './chat.schemas.js';
import { ChatSessionService } from './chat-session.service.js';
import { ChatWidgetService } from './chat-widget.service.js';

/** Header carrying the visitor's session token (never a cookie: the widget runs on other sites). */
const SESSION_HEADER = 'x-chat-session';

/**
 * The public web-chat API used by the widget. Anonymous: the widget key picks
 * the dealership, and the session token picks the conversation.
 */
@Controller('chat')
@Public()
export class ChatController {
  constructor(
    private readonly sessions: ChatSessionService,
    private readonly widgets: ChatWidgetService,
  ) {}

  @Post('sessions')
  @NotAudited('Anonymous chat start; the conversation itself is the record')
  start(
    @Body(new ZodValidationPipe(startChatSchema)) body: StartChatInput,
    @Req() req: Request,
    @Headers('origin') origin?: string,
  ): Promise<StartChatResponse> {
    return this.sessions.start(body, { clientIp: req.ip ?? 'unknown', origin });
  }

  /** The widget's look and what it offers, by its public key (before any session exists). */
  @Get('widget-config')
  widgetConfig(
    @Query(new ZodValidationPipe(widgetConfigQuerySchema)) query: { key: string },
  ): Promise<ChatWidgetConfig> {
    return this.widgets.config(query.key);
  }

  @Get('messages')
  async messages(@Headers(SESSION_HEADER) token?: string): Promise<ChatMessage[]> {
    return this.sessions.transcript(await this.sessions.authenticate(token));
  }

  @Post('messages')
  @HttpCode(201)
  @NotAudited('Customer messages are stored as the conversation record')
  async send(
    @Body(new ZodValidationPipe(sendChatMessageSchema)) body: SendChatMessageInput,
    @Headers(SESSION_HEADER) token?: string,
  ): Promise<SendChatMessageResponse> {
    return this.sessions.send(await this.sessions.authenticate(token), body);
  }
}
