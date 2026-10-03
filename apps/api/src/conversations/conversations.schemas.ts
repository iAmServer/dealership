import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const conversationListSchema = pageQuerySchema.extend({
  status: z.enum(['ACTIVE', 'AWAITING_HUMAN', 'HUMAN_ACTIVE', 'CLOSED']).optional(),
  channel: z.enum(['WEB_CHAT', 'SMS', 'VOICE']).optional(),
});

export type ConversationListParams = z.infer<typeof conversationListSchema>;
