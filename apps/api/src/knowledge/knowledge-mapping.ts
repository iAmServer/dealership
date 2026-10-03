import type { CrawlRun, Document, KnowledgeSource } from '@dealership/database';
import type {
  CrawlIssue,
  CrawlRunSummary,
  CrawlTrigger,
  KnowledgeDocumentSummary,
  KnowledgeSourceSummary,
} from '@dealership/types';

const iso = (date: Date | null) => date?.toISOString();
const opt = <T>(value: T | null) => value ?? undefined;

export function toSourceSummary(row: KnowledgeSource): KnowledgeSourceSummary {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    url: opt(row.url),
    status: row.status,
    documentCount: row.documentCount,
    chunkCount: row.chunkCount,
    lastIndexedAt: iso(row.lastIndexedAt),
    errorMessage: opt(row.errorMessage),
    createdAt: row.createdAt.toISOString(),
  };
}

export function toDocumentSummary(row: Document): KnowledgeDocumentSummary {
  return {
    id: row.id,
    sourceId: row.knowledgeSourceId,
    title: row.title,
    url: opt(row.url),
    format: opt(row.format),
    fileName: opt(row.fileName),
    sizeBytes: opt(row.sizeBytes),
    language: opt(row.languageOverride ?? row.language),
    languageOverride: opt(row.languageOverride),
    translationOfId: opt(row.translationOfId),
    status: row.status,
    chunkCount: row.chunkCount,
    lastIndexedAt: iso(row.lastIndexedAt),
    errorMessage: opt(row.errorMessage),
    createdAt: row.createdAt.toISOString(),
  };
}

export function toCrawlRunSummary(row: CrawlRun): CrawlRunSummary {
  return {
    id: row.id,
    trigger: row.trigger as CrawlTrigger,
    status: row.status,
    pagesFetched: row.pagesFetched,
    pagesIndexed: row.pagesIndexed,
    pagesUnchanged: row.pagesUnchanged,
    pagesSkipped: row.pagesSkipped,
    pagesFailed: row.pagesFailed,
    pagesRemoved: row.pagesRemoved,
    issues: Array.isArray(row.issues) ? (row.issues as unknown as CrawlIssue[]) : [],
    errorMessage: opt(row.errorMessage),
    startedAt: row.startedAt.toISOString(),
    finishedAt: iso(row.finishedAt),
  };
}
