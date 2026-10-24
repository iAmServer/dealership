import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  StartVoiceCallResponse,
  VoiceCallContext,
  VoiceToolResponse,
  VoiceTurnResponse,
} from '@dealership/types';
import { NotAudited } from '../audit/audited.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { VoiceAgentGuard } from './voice-agent.guard.js';
import { VoiceCallsService } from './voice-calls.service.js';
import {
  callIdSchema,
  toolNameSchema,
  voiceEndSchema,
  voiceToolSchema,
  voiceTurnSchema,
  type VoiceEndInput,
  type VoiceToolInput,
  type VoiceTurnInput,
} from './voice.schemas.js';

/** The widget's session token header, as for chat messages. */
const SESSION_HEADER = 'x-chat-session';

/** The widget starts and hangs up calls with its chat session token (Stage 12.2). */
@Controller('chat/call')
@Public()
export class VoiceCallsController {
  constructor(private readonly calls: VoiceCallsService) {}

  @Post()
  @NotAudited('VoiceCallsService writes voice_call.started')
  start(
    @Headers(SESSION_HEADER) token?: string,
    @Headers('origin') origin?: string,
  ): Promise<StartVoiceCallResponse> {
    return this.calls.start(token, origin);
  }

  @Delete(':callId')
  @HttpCode(204)
  @NotAudited('VoiceCallsService writes voice_call.ended')
  hangUp(
    @Param('callId', new ZodValidationPipe(callIdSchema)) callId: string,
    @Headers(SESSION_HEADER) token?: string,
  ): Promise<void> {
    return this.calls.hangUp(token, callId);
  }
}

/**
 * The voice agent's API (ADR-0011): authenticated with VOICE_AGENT_SECRET, and bound to
 * one call, whose dealership and conversation every request uses.
 */
@Controller('internal/voice/calls/:callId')
@Public()
@UseGuards(VoiceAgentGuard)
export class VoiceAgentController {
  constructor(private readonly calls: VoiceCallsService) {}

  @Get('context')
  context(
    @Param('callId', new ZodValidationPipe(callIdSchema)) callId: string,
  ): Promise<VoiceCallContext> {
    return this.calls.context(callId);
  }

  @Post('tools/:name')
  @HttpCode(200)
  @NotAudited('Each tool call is recorded as a ToolCall of the call’s AI run')
  tool(
    @Param('callId', new ZodValidationPipe(callIdSchema)) callId: string,
    @Param('name', new ZodValidationPipe(toolNameSchema)) name: string,
    @Body(new ZodValidationPipe(voiceToolSchema)) body: VoiceToolInput,
  ): Promise<VoiceToolResponse> {
    return this.calls.runTool(callId, name, body.arguments);
  }

  @Post('turns')
  @HttpCode(200)
  @NotAudited('What was said is stored as the conversation record')
  turn(
    @Param('callId', new ZodValidationPipe(callIdSchema)) callId: string,
    @Body(new ZodValidationPipe(voiceTurnSchema)) body: VoiceTurnInput,
  ): Promise<VoiceTurnResponse> {
    return this.calls.saveTurn(callId, body.role, body.content);
  }

  @Post('end')
  @HttpCode(204)
  @NotAudited('VoiceCallsService writes voice_call.ended')
  end(
    @Param('callId', new ZodValidationPipe(callIdSchema)) callId: string,
    @Body(new ZodValidationPipe(voiceEndSchema)) body: VoiceEndInput,
  ): Promise<void> {
    return this.calls.end(callId, body.reason);
  }
}
