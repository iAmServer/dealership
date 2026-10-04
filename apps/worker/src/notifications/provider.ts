import type { WorkerEnv } from '@dealership/config/node';
import {
  MockNotificationProvider,
  SmtpEmailProvider,
  TwilioNotificationProvider,
} from '@dealership/integrations';
import type { NotificationProvider } from '@dealership/types';

/**
 * SMS through Twilio and email through SMTP when configured; otherwise the mock,
 * which sends nothing (local development).
 */
export function createNotificationProvider(env: WorkerEnv): NotificationProvider {
  const mock = new MockNotificationProvider();
  const sms =
    env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN
      ? new TwilioNotificationProvider({
          accountSid: env.TWILIO_ACCOUNT_SID,
          authToken: env.TWILIO_AUTH_TOKEN,
        })
      : mock;
  const email = env.SMTP_URL ? new SmtpEmailProvider(env.SMTP_URL, env.EMAIL_FROM) : mock;
  return {
    sendSMS: (request) => sms.sendSMS(request),
    sendEmail: (request) => email.sendEmail(request),
  };
}
