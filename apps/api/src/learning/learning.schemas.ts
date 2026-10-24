import { LEARNING_CATEGORIES, MAX_FEEDBACK_COMMENT } from '@dealership/config';
import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

const category = z.enum(LEARNING_CATEGORIES);

export const feedbackSchema = z.object({
  rating: z.enum(['HELPFUL', 'NOT_HELPFUL']),
  reasons: z
    .array(category)
    .max(LEARNING_CATEGORIES.length)
    .default([])
    .transform((reasons) => [...new Set(reasons)]),
  comment: z.string().trim().max(MAX_FEEDBACK_COMMENT).optional(),
});

export const signalListSchema = pageQuerySchema.extend({
  status: z.enum(['OBSERVED', 'CONFIRMED', 'DISMISSED']).optional(),
  category: category.optional(),
  sourceType: z.enum(['HUMAN', 'CRM', 'TOOL', 'EVALUATION', 'SYSTEM']).optional(),
  conversationId: z.string().min(1).max(64).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
});

export const signalReviewSchema = z.object({
  status: z.enum(['CONFIRMED', 'DISMISSED']),
  note: z.string().trim().max(1000).optional(),
});

export type FeedbackInput = z.infer<typeof feedbackSchema>;
export type SignalListParams = z.infer<typeof signalListSchema>;
export type SignalReviewInput = z.infer<typeof signalReviewSchema>;
