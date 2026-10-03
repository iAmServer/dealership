import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import { createPrismaAdapter, PrismaClient } from '@dealership/database';
import { API_ENV } from '../config/api-env.js';

/**
 * The API's single Prisma client. Services that read or write dealership-owned
 * data must always filter by the caller's dealershipId (SPEC §5).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(API_ENV) env: ApiEnv) {
    super({ adapter: createPrismaAdapter(env.DATABASE_URL) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
