import type { WorkerEnv } from '@dealership/config/node';
import { MockNotificationProvider, TwilioNotificationProvider } from '@dealership/integrations';
import type { NotificationProvider } from '@dealership/types';

/** Twilio when configured; otherwise the mock, which sends nothing (local development). */
export function createNotificationProvider(env: WorkerEnv): NotificationProvider {
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN)
    return new TwilioNotificationProvider({
      accountSid: env.TWILIO_ACCOUNT_SID,
      authToken: env.TWILIO_AUTH_TOKEN,
    });
  return new MockNotificationProvider();
}
