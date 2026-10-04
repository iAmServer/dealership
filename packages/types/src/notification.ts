/** Notifications and consent (SPEC §35, Stage 9.1). */

export type NotificationChannel = 'SMS' | 'EMAIL';
export type ConsentStatus = 'EXPRESS' | 'IMPLIED' | 'REVOKED';
export type ConsentSource = 'WEB_CHAT' | 'STAFF' | 'INBOUND_SMS' | 'IMPORT';
export type NotificationStatus = 'QUEUED' | 'SENT' | 'BLOCKED' | 'FAILED';

/** Why a message was not sent. */
export type NotificationBlockReason =
  | 'NO_CONSENT'
  | 'OPTED_OUT'
  | 'CONSENT_EXPIRED'
  | 'RATE_LIMITED'
  /** The customer has no phone (SMS) or email (EMAIL). */
  | 'NO_ADDRESS';

export interface SendSMSRequest {
  /** E.164, e.g. `+15065550123`. */
  to: string;
  from: string;
  body: string;
  /** Lets a provider drop a duplicate send of the same message. */
  idempotencyKey: string;
}

export interface SendEmailRequest {
  to: string;
  /** The provider's default sender when omitted. */
  from?: string;
  subject: string;
  /** Plain text. */
  body: string;
  /** Extra MIME parts, e.g. an ADF/XML lead (Stage 11.6). */
  attachments?: { filename: string; contentType: string; content: string }[];
  idempotencyKey: string;
}

export interface NotificationResult {
  providerMessageId: string;
}

/** Sends messages (SPEC §35). Mock first; Twilio for SMS when configured. */
export interface NotificationProvider {
  sendSMS(request: SendSMSRequest): Promise<NotificationResult>;
  sendEmail?(request: SendEmailRequest): Promise<NotificationResult>;
}

/** A customer's consent on one channel, as the API shows it. */
export interface CustomerConsentView {
  channel: NotificationChannel;
  status: ConsentStatus | 'NONE';
  source?: ConsentSource;
  expiresAt?: string;
  updatedAt?: string;
}

export interface UpdateConsentRequest {
  status: 'EXPRESS' | 'REVOKED';
}

/** The `notifications` queue job: the notification's id; the rest is read from the database. */
export interface NotificationJob {
  notificationId: string;
}

/** What the delivery policy decided for a queued message. */
export type DeliveryDecision =
  | { action: 'SEND' }
  | { action: 'BLOCK'; reason: NotificationBlockReason }
  | { action: 'DEFER'; until: Date };
