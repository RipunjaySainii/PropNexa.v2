import { Global, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { LocalDiskStorageAdapter } from './local-disk.storage-adapter';
import { S3StorageAdapter } from './s3.storage-adapter';
import { STORAGE_ADAPTER, type StorageAdapter } from './storage.adapter';

export function createStorageAdapter(config: AppConfigService): StorageAdapter {
  if (config.env.STORAGE_DRIVER === 'local') {
    return new LocalDiskStorageAdapter(config);
  }
  if (config.env.STORAGE_DRIVER === 's3') {
    const { S3_REGION, S3_BUCKET, S3_ENDPOINT, S3_FORCE_PATH_STYLE, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } =
      config.env;
    if (!S3_REGION || !S3_BUCKET) {
      throw new Error('STORAGE_DRIVER=s3 requires S3_REGION and S3_BUCKET.');
    }
    return new S3StorageAdapter({
      region: S3_REGION,
      bucket: S3_BUCKET,
      endpoint: S3_ENDPOINT,
      forcePathStyle: S3_FORCE_PATH_STYLE,
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    });
  }
  throw new Error(`Unsupported STORAGE_DRIVER: ${String(config.env.STORAGE_DRIVER)}`);
}

@Global()
@Module({
  providers: [
    {
      provide: STORAGE_ADAPTER,
      inject: [AppConfigService],
      useFactory: createStorageAdapter,
    },
  ],
  exports: [STORAGE_ADAPTER],
})
export class StorageModule {}
