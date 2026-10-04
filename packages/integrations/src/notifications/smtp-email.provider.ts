import type { NotificationResult, SendEmailRequest } from '@dealership/types';
import nodemailer, { type Transporter } from 'nodemailer';

/** Email through SMTP (Stage 11.6, e.g. ADF/XML leads to a CRM). Used when `SMTP_URL` is set. */
export class SmtpEmailProvider {
  private readonly transport: Pick<Transporter, 'sendMail'>;

  constructor(
    smtpUrl: string,
    private readonly defaultFrom: string,
    transport?: Pick<Transporter, 'sendMail'>,
  ) {
    this.transport = transport ?? nodemailer.createTransport(smtpUrl);
  }

  async sendEmail(request: SendEmailRequest): Promise<NotificationResult> {
    const info = await this.transport.sendMail({
      from: request.from ?? this.defaultFrom,
      to: request.to,
      subject: request.subject,
      text: request.body,
      attachments: request.attachments?.map(({ filename, contentType, content }) => ({
        filename,
        contentType,
        content,
      })),
      headers: { 'X-Idempotency-Key': request.idempotencyKey },
    });
    return { providerMessageId: String(info.messageId) };
  }
}
