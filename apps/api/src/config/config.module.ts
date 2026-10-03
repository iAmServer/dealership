import { Global, Module } from '@nestjs/common';
import { apiEnvSchema, parseEnv } from '@dealership/config/node';
import { API_ENV } from './api-env.js';

@Global()
@Module({
  providers: [{ provide: API_ENV, useFactory: () => parseEnv(apiEnvSchema) }],
  exports: [API_ENV],
})
export class ConfigModule {}
