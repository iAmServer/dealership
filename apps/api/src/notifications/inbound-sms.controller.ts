import {
  Body,
  Controller,
  ForbiddenException,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
} from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import { handleInboundSms } from '@dealership/database';
import { isValidTwilioSignature } from '@dealership/integrations';
import { timingSafeEqual } from 'node:crypto';
import { NotAudited } from '../audit/audited.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { apiError } from '../common/api-error.js';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';

const PATH = '/notifications/inbound/sms';
const sameSecret = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Replies to a dealership's SMS number (Stage 9.1): STOP/ARRÊT opts the sender out,
 * START opts back in. Public, so every request must prove it came from Twilio (its
 * signature) or, without Twilio, carry `X-Inbound-Secret`. Disabled if neither is set.
 */
@Controller('notifications/inbound')
export class InboundSmsController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Post('sms')
  @Public()
  @NotAudited('handleInboundSms writes an audit event per consent change')
  @HttpCode(200)
  @Header('Content-Type', 'text/xml')
  async receive(
    @Body() body: Record<string, string>,
    @Headers('x-twilio-signature') signature?: string,
    @Headers('x-inbound-secret') secret?: string,
  ): Promise<string> {
    this.verify(body, signature, secret);
    if (typeof body.From === 'string' && typeof body.To === 'string')
      await handleInboundSms(this.prisma, {
        from: body.From,
        to: body.To,
        body: String(body.Body ?? ''),
      });
    // An empty TwiML reply: carriers send their own STOP/START confirmations.
    return '<Response/>';
  }

  private verify(body: Record<string, string>, signature?: string, secret?: string): void {
    const { TWILIO_AUTH_TOKEN, PUBLIC_API_URL, INBOUND_SMS_SECRET } = this.env;
    if (TWILIO_AUTH_TOKEN && PUBLIC_API_URL) {
      if (
        signature &&
        isValidTwilioSignature(TWILIO_AUTH_TOKEN, PUBLIC_API_URL + PATH, body, signature)
      )
        return;
    } else if (INBOUND_SMS_SECRET) {
      if (secret && sameSecret(secret, INBOUND_SMS_SECRET)) return;
    } else {
      throw new NotFoundException(apiError('NOT_FOUND', 'Inbound SMS is not configured'));
    }
    throw new ForbiddenException(apiError('AUTH_FORBIDDEN', 'Invalid inbound signature'));
  }
}
