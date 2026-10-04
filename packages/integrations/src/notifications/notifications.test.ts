import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MockNotificationProvider } from './mock-notification.provider.js';
import {
  isValidTwilioSignature,
  NotificationProviderError,
  TwilioNotificationProvider,
} from './twilio-notification.provider.js';

const sms = { to: '+15065550123', from: '+15065550100', body: 'Hi', idempotencyKey: 'k1' };

describe('MockNotificationProvider', () => {
  it('records what would have been sent, and can be made to fail', async () => {
    const provider = new MockNotificationProvider();
    const { providerMessageId } = await provider.sendSMS(sms);
    expect(providerMessageId).toMatch(/^mock-/);
    expect(provider.sent).toEqual([{ channel: 'SMS', ...sms }]);
    provider.failWith = new Error('down');
    await expect(provider.sendSMS(sms)).rejects.toThrow('down');
  });
});

describe('TwilioNotificationProvider', () => {
  it('posts the message with basic auth and returns its sid', async () => {
    const calls: [string, RequestInit][] = [];
    const provider = new TwilioNotificationProvider(
      { accountSid: 'AC123', authToken: 'secret' },
      async (url, init) => {
        calls.push([String(url), init!]);
        return new Response(JSON.stringify({ sid: 'SM42' }), { status: 201 });
      },
    );
    expect(await provider.sendSMS(sms)).toEqual({ providerMessageId: 'SM42' });
    const [url, init] = calls[0]!;
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('AC123:secret').toString('base64')}`,
    );
    expect(String(init.body)).toBe('To=%2B15065550123&From=%2B15065550100&Body=Hi');
  });

  it('throws on a refused message, so the job retries', async () => {
    const provider = new TwilioNotificationProvider(
      { accountSid: 'AC123', authToken: 'secret' },
      async () => new Response('{}', { status: 503 }),
    );
    await expect(provider.sendSMS(sms)).rejects.toBeInstanceOf(NotificationProviderError);
  });

  it('validates inbound webhook signatures', () => {
    const url = 'https://api.example.com/notifications/inbound/sms';
    const params = { From: '+15065550123', To: '+15065550100', Body: 'STOP' };
    const signature = createHmac('sha1', 'secret')
      .update(`${url}Body${params.Body}From${params.From}To${params.To}`)
      .digest('base64');
    expect(isValidTwilioSignature('secret', url, params, signature)).toBe(true);
    expect(isValidTwilioSignature('other', url, params, signature)).toBe(false);
    expect(isValidTwilioSignature('secret', url, { ...params, Body: 'START' }, signature)).toBe(
      false,
    );
  });
});

describe('SmtpEmailProvider', () => {
  it('sends with the default sender, the attachment and an idempotency header', async () => {
    const sent: Record<string, unknown>[] = [];
    const { SmtpEmailProvider } = await import('./smtp-email.provider.js');
    const provider = new SmtpEmailProvider('smtp://unused', 'leads@dealer.example', {
      sendMail: async (mail: Record<string, unknown>) => (sent.push(mail), { messageId: '<m1>' }),
    } as never);
    expect(
      await provider.sendEmail({
        to: 'crm@leads.example',
        subject: 'Lead',
        body: '<adf/>',
        attachments: [{ filename: 'lead.xml', contentType: 'application/xml', content: '<adf/>' }],
        idempotencyKey: 'adf:1',
      }),
    ).toEqual({ providerMessageId: '<m1>' });
    expect(sent[0]).toMatchObject({
      from: 'leads@dealer.example',
      to: 'crm@leads.example',
      text: '<adf/>',
      headers: { 'X-Idempotency-Key': 'adf:1' },
    });
  });
});
