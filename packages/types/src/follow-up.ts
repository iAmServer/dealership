import type { Locale } from './locale.js';
import type { NotificationBlockReason, NotificationChannel } from './notification.js';

/** What starts a follow-up (SPEC §17, Stage 9.2). */
export type FollowUpTrigger =
  'NEW_LEAD' | 'TEST_DRIVE_COMPLETED' | 'QUOTE_REQUESTED' | 'NO_RESPONSE' | 'APPOINTMENT_REMINDER';

export type FollowUpStatus = 'SCHEDULED' | 'SENT' | 'SKIPPED';

export interface FollowUpTemplate {
  /** Used for email; SMS sends the body only. */
  subject: string;
  body: string;
}

/** A template per language. A custom set must cover every language a customer may prefer. */
export type FollowUpTemplates = Partial<Record<Locale, FollowUpTemplate>>;

export interface FollowUpRuleView {
  trigger: FollowUpTrigger;
  enabled: boolean;
  delayMinutes: number;
  maxAttempts: number;
  channel: NotificationChannel;
  useAssistant: boolean;
  /** Null: the platform's templates, in both languages. */
  templates: FollowUpTemplates | null;
  defaults: Record<Locale, FollowUpTemplate>;
}

export type UpdateFollowUpRuleRequest = Partial<
  Pick<
    FollowUpRuleView,
    'enabled' | 'delayMinutes' | 'maxAttempts' | 'channel' | 'useAssistant' | 'templates'
  >
>;

/** Values a template may use: `{firstName}`, `{dealershipName}`, `{vehicle}`, `{appointmentTime}`. */
export interface FollowUpVariables {
  firstName: string;
  dealershipName: string;
  vehicle?: string;
  appointmentTime?: string;
}

/** A recent outgoing message, for the dashboard. */
export interface NotificationListItem {
  id: string;
  channel: NotificationChannel;
  purpose: string;
  status: 'QUEUED' | 'SENT' | 'BLOCKED' | 'FAILED';
  blockReason?: NotificationBlockReason;
  customerId?: string;
  customerName?: string;
  createdAt: string;
  sentAt?: string;
}
