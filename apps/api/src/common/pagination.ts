import type { Page } from '@dealership/types';
import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type PageParams = z.infer<typeof pageQuerySchema>;

export function skipTake({ page, pageSize }: PageParams): { skip: number; take: number } {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

export function toPage<T>(items: T[], total: number, { page, pageSize }: PageParams): Page<T> {
  return { items, total, page, pageSize };
}

/** Case-insensitive "contains" for free-text search. */
export const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
