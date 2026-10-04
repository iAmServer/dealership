import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const conversationListSchema = pageQuerySchema.extend({
  status: z.enum(['ACTIVE', 'AWAITING_HUMAN', 'HUMAN_ACTIVE', 'CLOSED']).optional(),
  channel: z.enum(['WEB_CHAT', 'SMS', 'VOICE']).optional(),
  /** A user id, or `me`. */
  assignedUserId: z.string().min(1).max(64).optional(),
});

export const staffReplySchema = z.object({ content: z.string().trim().min(1).max(4000) });

export const assignConversationSchema = z.object({
  assignedUserId: z.string().min(1).max(64).nullable(),
});

export type StaffReplyInput = z.infer<typeof staffReplySchema>;
export type AssignConversationInput = z.infer<typeof assignConversationSchema>;

export type ConversationListParams = z.infer<typeof conversationListSchema>;
