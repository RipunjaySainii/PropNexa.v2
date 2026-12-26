import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { S3StorageAdapter } from './s3.storage-adapter';
import { createStorageAdapter } from './storage.module';
import { LocalDiskStorageAdapter } from './local-disk.storage-adapter';
import type { AppConfigService } from '../../config/app-config.service';

function createFakeClient(sendImpl: (command: unknown) => Promise<unknown>) {
  const send = vi.fn(sendImpl);
  const destroy = vi.fn();
  const client = { send, destroy } as unknown as S3Client;
  return { client, send, destroy };
}

describe('S3StorageAdapter', () => {
  const options = {
    region: 'ap-south-1',
    bucket: 'propnexa-private-docs',
  };

  it('puts objects with private bucket coordinates, content type and SSE-S3', async () => {
    const fake = createFakeClient(async () => ({}));
    const adapter = new S3StorageAdapter(options, fake.client);
    const data = Buffer.from('hello');

    const result = await adapter.putObject({
      key: 'users/u1/file.pdf',
      data,
      contentType: 'application/pdf',
    });

    expect(result).toEqual({ key: 'users/u1/file.pdf', sizeBytes: 5 });
    expect(fake.send).toHaveBeenCalledTimes(1);
    const command = fake.send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect((command as PutObjectCommand).input).toMatchObject({
      Bucket: 'propnexa-private-docs',
      Key: 'users/u1/file.pdf',
      Body: data,
      ContentType: 'application/pdf',
      ServerSideEncryption: 'AES256',
    });
  });

  it('gets objects from transformable and async-iterable bodies', async () => {
    const fake = createFakeClient(async () => ({
      Body: { transformToByteArray: async () => new TextEncoder().encode('pdf-bytes') },
    }));
    const adapter = new S3StorageAdapter(options, fake.client);
    await expect(adapter.getObject('users/u1/file.pdf')).resolves.toEqual(
      Buffer.from('pdf-bytes'),
    );
    expect(fake.send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);

    const streaming = createFakeClient(async () => ({
      Body: (async function* () {
        yield new TextEncoder().encode('stream-');
        yield new TextEncoder().encode('bytes');
      })(),
    }));
    const streamingAdapter = new S3StorageAdapter(options, streaming.client);
    await expect(streamingAdapter.getObject('users/u1/file.pdf')).resolves.toEqual(
      Buffer.from('stream-bytes'),
    );
  });

  it('checks existence via HeadObject and maps 404 to false', async () => {
    const present = createFakeClient(async () => ({}));
    const presentAdapter = new S3StorageAdapter(options, present.client);
    await expect(presentAdapter.exists('users/u1/file.pdf')).resolves.toBe(true);
    expect(present.send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);

    const missing = createFakeClient(async () => {
      throw Object.assign(new Error('NotFound'), { $metadata: { httpStatusCode: 404 } });
    });
    const missingAdapter = new S3StorageAdapter(options, missing.client);
    await expect(missingAdapter.exists('users/u1/file.pdf')).resolves.toBe(false);

    const failing = createFakeClient(async () => {
      throw Object.assign(new Error('AccessDenied'), { $metadata: { httpStatusCode: 403 } });
    });
    const failingAdapter = new S3StorageAdapter(options, failing.client);
    await expect(failingAdapter.exists('users/u1/file.pdf')).rejects.toThrow('AccessDenied');
  });

  it('deletes objects and destroys the client on shutdown', async () => {
    const fake = createFakeClient(async () => ({}));
    const adapter = new S3StorageAdapter(options, fake.client);
    await adapter.deleteObject('users/u1/file.pdf');
    expect(fake.send.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);
    adapter.onApplicationShutdown();
    expect(fake.destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects unsafe keys before calling S3 and requires bucket configuration', async () => {
    const fake = createFakeClient(async () => ({}));
    const adapter = new S3StorageAdapter(options, fake.client);
    await expect(adapter.getObject('../escape')).rejects.toThrow();
    await expect(
      adapter.putObject({ key: '/abs', data: Buffer.from('x'), contentType: 'text/plain' }),
    ).rejects.toThrow();
    expect(fake.send).not.toHaveBeenCalled();
    expect(() => new S3StorageAdapter({ region: 'ap-south-1', bucket: '' }, fake.client)).toThrow();
  });

  it('generates SigV4 presigned upload and download URLs', async () => {
    const adapter = new S3StorageAdapter({
      region: 'ap-south-1',
      bucket: 'propnexa-private-docs',
      accessKeyId: 'AKIAEXAMPLE123456',
      secretAccessKey: 'secret-key-example-1234567890',
    });

    const upload = await adapter.getPresignedUploadUrl({
      key: 'users/u1/brochure.pdf',
      contentType: 'application/pdf',
      expiresInSeconds: 300,
    });
    expect(upload.key).toBe('users/u1/brochure.pdf');
    expect(upload.expiresInSeconds).toBe(300);
    expect(upload.url).toContain('https://propnexa-private-docs.s3.ap-south-1.amazonaws.com/users/u1/brochure.pdf?');
    expect(upload.url).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');
    expect(upload.url).toContain('X-Amz-Signature=');

    const download = await adapter.getPresignedDownloadUrl('users/u1/brochure.pdf', 120);
    expect(download.expiresInSeconds).toBe(120);
    expect(download.url).toContain('X-Amz-SignedHeaders=host');
  });

  it('selects local or S3 adapters from config', () => {
    const baseEnv = {
      STORAGE_DRIVER: 'local',
      LOCAL_UPLOAD_DIR: './var/uploads',
      S3_FORCE_PATH_STYLE: false,
    };
    const local = createStorageAdapter({
      env: baseEnv,
      localUploadRoot: 'C:/tmp/uploads',
    } as unknown as AppConfigService);
    expect(local).toBeInstanceOf(LocalDiskStorageAdapter);

    const s3 = createStorageAdapter({
      env: {
        ...baseEnv,
        STORAGE_DRIVER: 's3',
        S3_REGION: 'ap-south-1',
        S3_BUCKET: 'bucket',
      },
      localUploadRoot: 'C:/tmp/uploads',
    } as unknown as AppConfigService);
    expect(s3).toBeInstanceOf(S3StorageAdapter);
    (s3 as S3StorageAdapter).onApplicationShutdown();

    expect(() =>
      createStorageAdapter({
        env: { ...baseEnv, STORAGE_DRIVER: 's3', S3_REGION: undefined, S3_BUCKET: undefined },
        localUploadRoot: 'C:/tmp/uploads',
      } as unknown as AppConfigService),
    ).toThrow(/S3_REGION and S3_BUCKET/);
  });
});
