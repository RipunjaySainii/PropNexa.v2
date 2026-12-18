import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfigService } from './app-config.service';

@Global()
@Module({
  providers: [
    AppConfigService,
    { provide: APP_CONFIG, useExisting: AppConfigService },
  ],
  exports: [AppConfigService, APP_CONFIG],
})
export class AppConfigModule {}
