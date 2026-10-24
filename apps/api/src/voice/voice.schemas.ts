import { VOICE_CALL_END_REASONS } from '@dealership/config';
import { z } from 'zod';

export const callIdSchema = z.string().trim().min(1).max(64);

export const voiceToolSchema = z.object({ arguments: z.unknown().optional() }).strict();
export type VoiceToolInput = z.infer<typeof voiceToolSchema>;

export const voiceTurnSchema = z
  .object({
    role: z.enum(['USER', 'ASSISTANT']),
    content: z.string().max(8000),
  })
  .strict();
export type VoiceTurnInput = z.infer<typeof voiceTurnSchema>;

export const voiceEndSchema = z.object({ reason: z.enum(VOICE_CALL_END_REASONS) }).strict();
export type VoiceEndInput = z.infer<typeof voiceEndSchema>;

/** Tool names as the executor accepts them; anything else is refused before it runs. */
export const toolNameSchema = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/);
