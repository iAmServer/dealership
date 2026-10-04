import type {
  NotificationProvider,
  NotificationResult,
  SendEmailRequest,
  SendSMSRequest,
} from '@dealership/types';
import { randomUUID } from 'node:crypto';

export type SentMessage =
  ({ channel: 'SMS' } & SendSMSRequest) | ({ channel: 'EMAIL' } & SendEmailRequest);

/**
 * Sends nothing: records each message so local development and tests can see what
 * would have gone out. `failWith` makes every send throw, to exercise retries.
 */
export class MockNotificationProvider implements NotificationProvider {
  readonly sent: SentMessage[] = [];
  failWith?: Error;

  async sendSMS(request: SendSMSRequest): Promise<NotificationResult> {
    return this.record({ channel: 'SMS', ...request });
  }

  async sendEmail(request: SendEmailRequest): Promise<NotificationResult> {
    return this.record({ channel: 'EMAIL', ...request });
  }

  private record(message: SentMessage): NotificationResult {
    if (this.failWith) throw this.failWith;
    this.sent.push(message);
    return { providerMessageId: `mock-${randomUUID()}` };
  }
}
