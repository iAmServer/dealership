import { z } from 'zod';

export const createSourceSchema = z.object({
  type: z.enum(['PDF', 'DOCX', 'TEXT', 'FAQ', 'INTERNAL_DOCUMENT']),
  name: z.string().trim().min(1).max(120),
});

/** Multipart text fields that come with an upload. */
export const uploadFieldsSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  language: z.enum(['en', 'fr-CA']).optional(),
});

export const updateDocumentSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    languageOverride: z.enum(['en', 'fr-CA']).nullable(),
    translationOfId: z.string().min(1).max(64).nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type CreateSourceInput = z.infer<typeof createSourceSchema>;
export type UploadFields = z.infer<typeof uploadFieldsSchema>;
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
