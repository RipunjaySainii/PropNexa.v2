import { Global, Module } from '@nestjs/common';
import { PostgresThrottlerStorage } from './postgres-throttler.storage';

@Global()
@Module({
  providers: [PostgresThrottlerStorage],
  exports: [PostgresThrottlerStorage],
})
export class ThrottlingModule {}
