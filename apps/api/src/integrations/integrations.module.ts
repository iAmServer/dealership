import { Global, Module } from '@nestjs/common';
import { secretBoxFromEnv, type ApiEnv } from '@dealership/config/node';
import { API_ENV } from '../config/api-env.js';
import { DealershipProviderFactory } from './dealership-provider.factory.js';
import { IntegrationsController } from './integrations.controller.js';
import { IntegrationsService } from './integrations.service.js';
import { INTEGRATION_SECRETS } from './integrations.tokens.js';

@Global()
@Module({
  controllers: [IntegrationsController],
  providers: [
    DealershipProviderFactory,
    IntegrationsService,
    {
      provide: INTEGRATION_SECRETS,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => secretBoxFromEnv(env),
    },
  ],
  exports: [DealershipProviderFactory, IntegrationsService],
})
export class IntegrationsModule {}
