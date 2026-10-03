import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { KnowledgeRetriever, type VectorStoreFactory } from '@dealership/ai';
import { INDEXING_JOB_OPTIONS } from '@dealership/config';
import { refreshSourceStatus } from '@dealership/database';
import { documentStorageKey, type FileStorage } from '@dealership/integrations';
import type {
  KnowledgeDocumentSummary,
  KnowledgeIndexingJob,
  KnowledgeSearchResponse,
  KnowledgeSourceDetail,
  KnowledgeSourceSummary,
} from '@dealership/types';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toDocumentSummary, toSourceSummary } from './knowledge-mapping.js';
import type {
  CreateSourceInput,
  SearchInput,
  UpdateDocumentInput,
  UpdateSourceInput,
  UploadFields,
} from './knowledge.schemas.js';
import { FILE_STORAGE, KNOWLEDGE_QUEUE, VECTOR_STORES } from './knowledge.tokens.js';
import { detectFormat, MAX_UPLOAD_BYTES } from './upload-format.js';
import { WebsiteSourcesService } from './website-sources.service.js';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * Knowledge sources and documents (SPEC §22). Uploads are stored and queued;
 * the worker does the slow work (extraction, chunking, embedding), so no HTTP
 * request waits on it (SPEC §30).
 */
@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(KNOWLEDGE_QUEUE) private readonly queue: Queue<KnowledgeIndexingJob>,
    @Inject(VECTOR_STORES) private readonly vectorStores: VectorStoreFactory,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly websites: WebsiteSourcesService,
  ) {}

  async listSources(dealershipId: string): Promise<KnowledgeSourceSummary[]> {
    const rows = await this.prisma.knowledgeSource.findMany({
      where: { dealershipId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toSourceSummary);
  }

  async getSource(dealershipId: string, id: string): Promise<KnowledgeSourceDetail> {
    const row = await this.prisma.knowledgeSource.findFirst({
      where: { id, dealershipId },
      include: { documents: { orderBy: { createdAt: 'desc' } } },
    });
    if (!row) throw notFound('Knowledge source');
    const detail = { ...toSourceSummary(row), documents: row.documents.map(toDocumentSummary) };
    if (row.type !== 'WEBSITE' || !row.url) return detail;
    return {
      ...detail,
      config: this.websites.resolveConfig(row.url, {}, row.config),
      crawls: await this.websites.recentCrawls(dealershipId, id),
    };
  }

  async createSource(
    dealershipId: string,
    input: CreateSourceInput,
  ): Promise<KnowledgeSourceSummary> {
    if (input.type !== 'WEBSITE')
      return toSourceSummary(
        await this.prisma.knowledgeSource.create({ data: { ...input, dealershipId } }),
      );
    const config = this.websites.resolveConfig(input.url, input.config);
    const row = await this.prisma.knowledgeSource.create({
      data: {
        dealershipId,
        type: 'WEBSITE',
        name: input.name,
        url: input.url,
        config: { ...config },
      },
    });
    await this.websites.created(row, config);
    return toSourceSummary(row);
  }

  /** Renames a source; for websites, also changes crawl settings and the re-crawl schedule. */
  async updateSource(
    dealershipId: string,
    id: string,
    input: UpdateSourceInput,
  ): Promise<KnowledgeSourceSummary> {
    const source = await this.prisma.knowledgeSource.findFirst({ where: { id, dealershipId } });
    if (!source) throw notFound('Knowledge source');
    if (input.config && (source.type !== 'WEBSITE' || !source.url))
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Only website sources have crawl settings'),
      );
    const config =
      input.config && this.websites.resolveConfig(source.url!, input.config, source.config);
    const row = await this.prisma.knowledgeSource.update({
      where: { id },
      data: { name: input.name, ...(config && { config: { ...config } }) },
    });
    if (config) await this.websites.schedule(dealershipId, id, config);
    return toSourceSummary(row);
  }

  async upload(
    dealershipId: string,
    sourceId: string,
    file: UploadedFile | undefined,
    fields: UploadFields,
  ): Promise<KnowledgeDocumentSummary> {
    if (!file)
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Attach a file in the "file" field'),
      );
    if (file.size > MAX_UPLOAD_BYTES)
      throw new PayloadTooLargeException(apiError('FILE_TOO_LARGE', 'Files can be up to 20 MB'));
    const source = await this.prisma.knowledgeSource.findFirst({
      where: { id: sourceId, dealershipId },
    });
    if (!source) throw notFound('Knowledge source');
    if (source.type === 'WEBSITE')
      throw new BadRequestException(
        apiError('UNSUPPORTED_FILE', 'Website sources are crawled, not uploaded'),
      );

    const format = detectFormat(source.type, file.originalname, file.buffer);
    const id = randomUUID();
    const storageKey = documentStorageKey(dealershipId, id, file.originalname);
    await this.storage.put(storageKey, file.buffer);
    const row = await this.prisma.document.create({
      data: {
        id,
        dealershipId,
        knowledgeSourceId: sourceId,
        title: fields.title ?? file.originalname.replace(/\.[^.]+$/, ''),
        languageOverride: fields.language,
        format,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
      },
    });
    await this.enqueue(dealershipId, row.id, sourceId);
    return toDocumentSummary(row);
  }

  async updateDocument(
    dealershipId: string,
    id: string,
    input: UpdateDocumentInput,
  ): Promise<KnowledgeDocumentSummary> {
    const current = await this.findDocument(dealershipId, id);
    if (input.translationOfId)
      await this.assertTranslationTarget(dealershipId, id, input.translationOfId);
    // Title and language are stored on every vector, so changing them re-indexes in full.
    const reindex = input.title !== undefined || input.languageOverride !== undefined;
    const row = await this.prisma.document.update({
      where: { id: current.id },
      data: { ...input, ...(reindex && { contentHash: null, status: 'PENDING' }) },
    });
    if (reindex) await this.enqueue(dealershipId, id, row.knowledgeSourceId);
    return toDocumentSummary(row);
  }

  /** Re-reads the file and rebuilds every chunk and vector, even if the content is unchanged. */
  async reindex(dealershipId: string, id: string): Promise<KnowledgeDocumentSummary> {
    const current = await this.findDocument(dealershipId, id);
    const row = await this.prisma.document.update({
      where: { id: current.id },
      data: { contentHash: null, status: 'PENDING', errorMessage: null },
    });
    await this.enqueue(dealershipId, id, row.knowledgeSourceId);
    return toDocumentSummary(row);
  }

  /** Vectors first: if Pinecone is down, nothing is deleted and the call can be retried. */
  async deleteDocument(dealershipId: string, id: string): Promise<void> {
    const document = await this.findDocument(dealershipId, id);
    await this.deleteVectors(dealershipId, [id]);
    await this.prisma.document.updateMany({
      where: { dealershipId, translationOfId: id },
      data: { translationOfId: null },
    });
    await this.prisma.document.delete({ where: { id } });
    if (document.storageKey) await this.storage.delete(document.storageKey);
    await refreshSourceStatus(this.prisma, dealershipId, document.knowledgeSourceId);
  }

  async deleteSource(dealershipId: string, id: string): Promise<void> {
    const source = await this.prisma.knowledgeSource.findFirst({
      where: { id, dealershipId },
      include: { documents: { select: { id: true, storageKey: true } } },
    });
    if (!source) throw notFound('Knowledge source');
    const ids = source.documents.map((document) => document.id);
    await this.deleteVectors(dealershipId, ids);
    await this.prisma.document.updateMany({
      where: { dealershipId, translationOfId: { in: ids } },
      data: { translationOfId: null },
    });
    await this.prisma.knowledgeSource.delete({ where: { id } });
    // After the delete succeeds: a failed delete (503) keeps its re-crawl schedule.
    if (source.type === 'WEBSITE') await this.websites.unschedule(id);
    await Promise.all(
      source.documents.map((document) =>
        document.storageKey ? this.storage.delete(document.storageKey) : undefined,
      ),
    );
  }

  /** What the agents would retrieve for this question, scoped to the caller's dealership. */
  async search(dealershipId: string, input: SearchInput): Promise<KnowledgeSearchResponse> {
    const { query, ...options } = input;
    const retriever = new KnowledgeRetriever(this.vectorStores(dealershipId), options);
    try {
      return { results: await retriever.search(query) };
    } catch (error) {
      this.logger.error('Knowledge search failed', error as Error);
      throw new ServiceUnavailableException(
        apiError('KNOWLEDGE_UNAVAILABLE', 'The vector store is unavailable'),
      );
    }
  }

  private async findDocument(dealershipId: string, id: string) {
    const document = await this.prisma.document.findFirst({ where: { id, dealershipId } });
    if (!document) throw notFound('Document');
    return document;
  }

  private async assertTranslationTarget(
    dealershipId: string,
    id: string,
    targetId: string,
  ): Promise<void> {
    const target =
      targetId !== id &&
      (await this.prisma.document.count({ where: { id: targetId, dealershipId } }));
    if (!target) {
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Link a translation to another document of this dealership', [
          { path: 'translationOfId', message: 'Unknown or same document' },
        ]),
      );
    }
  }

  private async enqueue(dealershipId: string, documentId: string, sourceId: string): Promise<void> {
    await this.queue.add('index', { dealershipId, documentId }, INDEXING_JOB_OPTIONS);
    await refreshSourceStatus(this.prisma, dealershipId, sourceId);
  }

  private async deleteVectors(dealershipId: string, documentIds: string[]): Promise<void> {
    const store = this.vectorStores(dealershipId);
    try {
      for (const documentId of documentIds) await store.deleteByDocument(documentId);
    } catch (error) {
      this.logger.error('Vector store delete failed', error as Error);
      throw new ServiceUnavailableException(
        apiError('KNOWLEDGE_UNAVAILABLE', 'The vector store is unavailable'),
      );
    }
  }
}
