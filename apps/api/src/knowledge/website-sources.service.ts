import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  CRAWL_JOB_OPTIONS,
  crawlJobKey,
  resolveWebsiteConfig,
  type WebsiteConfigInput,
} from '@dealership/config';
import type { KnowledgeSource } from '@dealership/database';
import type { CrawlRunSummary, WebsiteCrawlJob, WebsiteSourceConfig } from '@dealership/types';
import type { Queue } from 'bullmq';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toCrawlRunSummary } from './knowledge-mapping.js';
import { CRAWL_QUEUE } from './knowledge.tokens.js';
import { addMilliseconds, milliseconds } from 'date-fns';

const RECENT_CRAWLS = 10;

/**
 * WEBSITE sources (SPEC §23): crawl settings, on-demand crawls and the repeatable
 * re-crawl schedule. The crawl itself runs in the worker.
 */
@Injectable()
export class WebsiteSourcesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CRAWL_QUEUE) private readonly queue: Queue<WebsiteCrawlJob>,
  ) {}

  /** Fills defaults and validates; a 400 names the offending field. */
  resolveConfig(url: string, input?: WebsiteConfigInput, current?: unknown): WebsiteSourceConfig {
    const result = resolveWebsiteConfig(url, input, current);
    if ('error' in result)
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', result.error, [{ path: result.path, message: result.error }]),
      );
    return result.config;
  }

  /** The first crawl runs now; later ones follow the schedule. */
  async created(source: KnowledgeSource, config: WebsiteSourceConfig): Promise<void> {
    await this.enqueue(source.dealershipId, source.id, 'created');
    await this.schedule(source.dealershipId, source.id, config);
  }

  async crawlNow(dealershipId: string, sourceId: string): Promise<void> {
    const source = await this.prisma.knowledgeSource.findFirst({
      where: { id: sourceId, dealershipId },
    });
    if (!source) throw notFound('Knowledge source');
    if (source.type !== 'WEBSITE')
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Only website sources can be crawled'),
      );
    await this.enqueue(dealershipId, sourceId, 'manual');
  }

  async recentCrawls(dealershipId: string, sourceId: string): Promise<CrawlRunSummary[]> {
    const runs = await this.prisma.crawlRun.findMany({
      where: { dealershipId, knowledgeSourceId: sourceId },
      orderBy: { startedAt: 'desc' },
      take: RECENT_CRAWLS,
    });
    return runs.map(toCrawlRunSummary);
  }

  /** Re-crawls every `recrawlIntervalHours`, starting one interval from now; 0 turns it off. */
  async schedule(
    dealershipId: string,
    sourceId: string,
    config: WebsiteSourceConfig,
  ): Promise<void> {
    if (!config.recrawlIntervalHours) {
      await this.unschedule(sourceId);
      return;
    }
    const every = milliseconds({ hours: config.recrawlIntervalHours });
    await this.queue.upsertJobScheduler(
      crawlJobKey(sourceId),
      { every, startDate: addMilliseconds(new Date(), every) },
      {
        name: 'crawl',
        data: { dealershipId, sourceId, trigger: 'scheduled' },
        opts: CRAWL_JOB_OPTIONS,
      },
    );
  }

  async unschedule(sourceId: string): Promise<void> {
    await this.queue.removeJobScheduler(crawlJobKey(sourceId));
  }

  /**
   * At most one crawl waits per source: asking again while one is queued is a no-op,
   * and asking while one runs queues exactly one more for when it ends.
   */
  private async enqueue(
    dealershipId: string,
    sourceId: string,
    trigger: WebsiteCrawlJob['trigger'],
  ): Promise<void> {
    await this.queue.add(
      'crawl',
      { dealershipId, sourceId, trigger },
      {
        ...CRAWL_JOB_OPTIONS,
        deduplication: { id: crawlJobKey(sourceId), keepLastIfActive: true },
      },
    );
  }
}
