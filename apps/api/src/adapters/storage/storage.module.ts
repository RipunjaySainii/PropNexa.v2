import { Global, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { LocalDiskStorageAdapter } from './local-disk.storage-adapter';
import { STORAGE_ADAPTER } from './storage.adapter';

@Global()
@Module({
  providers: [
    {
      provide: STORAGE_ADAPTER,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => {
        if (config.env.STORAGE_DRIVER !== 'local') {
          throw new Error(`Unsupported STORAGE_DRIVER: ${config.env.STORAGE_DRIVER}`);
        }
        return new LocalDiskStorageAdapter(config);
      },
    },
  ],
  exports: [STORAGE_ADAPTER],
})
export class StorageModule {}
