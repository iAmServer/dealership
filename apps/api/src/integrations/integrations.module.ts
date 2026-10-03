import { Global, Module } from '@nestjs/common';
import { DealershipProviderFactory } from './dealership-provider.factory.js';

@Global()
@Module({
  providers: [DealershipProviderFactory],
  exports: [DealershipProviderFactory],
})
export class IntegrationsModule {}
