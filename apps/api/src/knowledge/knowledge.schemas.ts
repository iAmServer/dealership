import { websiteConfigInputSchema } from '@dealership/config';
import { z } from 'zod';

const name = z.string().trim().min(1).max(120);

export const createSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['PDF', 'DOCX', 'TEXT', 'FAQ', 'INTERNAL_DOCUMENT']), name }),
  z.object({
    type: z.literal('WEBSITE'),
    name,
    url: z
      .string()
      .trim()
      .url()
      .max(2000)
      .refine((value) => /^https?:\/\//i.test(value), 'Use an http(s) URL'),
    config: websiteConfigInputSchema.optional(),
  }),
]);

export const updateSourceSchema = z
  .object({ name, config: websiteConfigInputSchema })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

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

export const searchSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    topK: z.number().int().min(1).max(20).optional(),
    documentTypes: z
      .array(z.enum(['WEBSITE', 'PDF', 'DOCX', 'TEXT', 'FAQ', 'INTERNAL_DOCUMENT']))
      .min(1)
      .optional(),
    languages: z
      .array(z.enum(['en', 'fr-CA']))
      .min(1)
      .optional(),
    minScore: z.number().min(-1).max(1).optional(),
  })
  .strict();

export type SearchInput = z.infer<typeof searchSchema>;
export type CreateSourceInput = z.infer<typeof createSourceSchema>;
export type UpdateSourceInput = z.infer<typeof updateSourceSchema>;
export type UploadFields = z.infer<typeof uploadFieldsSchema>;
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
