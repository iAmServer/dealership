import type { NotificationProvider, NotificationResult, SendSMSRequest } from '@dealership/types';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
}

export class NotificationProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'NotificationProviderError';
  }
}

/**
 * SMS through Twilio's Messages API (SPEC §35). Not needed locally: the mock is
 * used unless `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` are set.
 */
export class TwilioNotificationProvider implements NotificationProvider {
  constructor(
    private readonly config: TwilioConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async sendSMS(request: SendSMSRequest): Promise<NotificationResult> {
    const { accountSid, authToken } = this.config;
    const response = await this.fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: request.to, From: request.from, Body: request.body }),
      },
    );
    if (!response.ok)
      throw new NotificationProviderError(
        `Twilio refused the message (${response.status})`,
        response.status,
      );
    const { sid } = (await response.json()) as { sid: string };
    return { providerMessageId: sid };
  }
}

/**
 * Checks an inbound webhook's `X-Twilio-Signature`: HMAC-SHA1 of the full URL followed
 * by each POST parameter's name and value, sorted by name, keyed with the auth token.
 */
export function isValidTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string,
): boolean {
  const payload = Object.keys(params)
    .sort()
    .reduce((text, key) => text + key + params[key], url);
  const expected = createHmac('sha1', authToken).update(payload).digest();
  const given = Buffer.from(signature, 'base64');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
