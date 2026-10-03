import type { Document, KnowledgeSource } from '@dealership/database';
import type { KnowledgeDocumentSummary, KnowledgeSourceSummary } from '@dealership/types';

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
