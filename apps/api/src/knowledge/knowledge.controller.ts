import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UploadedFile as UploadedFileParam,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type {
  KnowledgeDocumentSummary,
  KnowledgeSearchResponse,
  KnowledgeSourceDetail,
  KnowledgeSourceSummary,
} from '@dealership/types';
import { Audited, NotAudited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  createSourceSchema,
  searchSchema,
  updateDocumentSchema,
  updateSourceSchema,
  uploadFieldsSchema,
  type CreateSourceInput,
  type SearchInput,
  type UpdateDocumentInput,
  type UpdateSourceInput,
  type UploadFields,
} from './knowledge.schemas.js';
import { KnowledgeService, type UploadedFile } from './knowledge.service.js';
import { MAX_UPLOAD_BYTES } from './upload-format.js';
import { WebsiteSourcesService } from './website-sources.service.js';

@Controller('knowledge')
export class KnowledgeController {
  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly websites: WebsiteSourcesService,
  ) {}

  /** Internal: shows what retrieval returns for a question, with scores (debugging, SPEC §25). */
  @Post('search')
  @HttpCode(200)
  @RequirePermissions('knowledge:manage')
  @NotAudited('Read-only search; nothing changes')
  search(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(searchSchema)) body: SearchInput,
  ): Promise<KnowledgeSearchResponse> {
    return this.knowledge.search(tenant.dealershipId, body);
  }

  @Get('sources')
  @RequirePermissions('knowledge:read')
  listSources(@CurrentTenant() tenant: TenantContext): Promise<KnowledgeSourceSummary[]> {
    return this.knowledge.listSources(tenant.dealershipId);
  }

  @Get('sources/:id')
  @RequirePermissions('knowledge:read')
  getSource(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<KnowledgeSourceDetail> {
    return this.knowledge.getSource(tenant.dealershipId, id);
  }

  @Post('sources')
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_source.created', 'KnowledgeSource')
  createSource(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createSourceSchema)) body: CreateSourceInput,
  ): Promise<KnowledgeSourceSummary> {
    return this.knowledge.createSource(tenant.dealershipId, body);
  }

  @Patch('sources/:id')
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_source.updated', 'KnowledgeSource')
  updateSource(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSourceSchema)) body: UpdateSourceInput,
  ): Promise<KnowledgeSourceSummary> {
    return this.knowledge.updateSource(tenant.dealershipId, id, body);
  }

  /** Queues a crawl of a website source now. Asking again while one is queued does nothing. */
  @Post('sources/:id/crawl')
  @HttpCode(202)
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_source.crawl_requested', 'KnowledgeSource')
  async crawl(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<{ queued: true }> {
    await this.websites.crawlNow(tenant.dealershipId, id);
    return { queued: true };
  }

  @Delete('sources/:id')
  @HttpCode(204)
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_source.deleted', 'KnowledgeSource')
  deleteSource(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<void> {
    return this.knowledge.deleteSource(tenant.dealershipId, id);
  }

  /** multipart/form-data: `file`, plus optional `title` and `language`. Indexing happens in the worker. */
  @Post('sources/:id/documents')
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_document.uploaded', 'KnowledgeSource')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1 } }),
  )
  upload(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') sourceId: string,
    @UploadedFileParam() file: UploadedFile | undefined,
    @Body(new ZodValidationPipe(uploadFieldsSchema)) fields: UploadFields,
  ): Promise<KnowledgeDocumentSummary> {
    return this.knowledge.upload(tenant.dealershipId, sourceId, file, fields);
  }

  @Patch('documents/:id')
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_document.updated', 'Document')
  updateDocument(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDocumentSchema)) body: UpdateDocumentInput,
  ): Promise<KnowledgeDocumentSummary> {
    return this.knowledge.updateDocument(tenant.dealershipId, id, body);
  }

  @Post('documents/:id/reindex')
  @HttpCode(202)
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_document.reindexed', 'Document')
  reindex(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<KnowledgeDocumentSummary> {
    return this.knowledge.reindex(tenant.dealershipId, id);
  }

  @Delete('documents/:id')
  @HttpCode(204)
  @RequirePermissions('knowledge:manage')
  @Audited('knowledge_document.deleted', 'Document')
  deleteDocument(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<void> {
    return this.knowledge.deleteDocument(tenant.dealershipId, id);
  }
}
