import crypto from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { OnApplicationShutdown } from '@nestjs/common';
import { assertSafeStorageKey } from './storage-key';
import type {
  PresignedUrlResult,
  PresignUploadInput,
  PutObjectInput,
  PutObjectResult,
  StorageAdapter,
} from './storage.adapter';

export interface S3StorageAdapterOptions {
  region: string;
  bucket: string;
  endpoint?: string;
  forcePathStyle?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
}

function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    name?: string;
    Code?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.$metadata?.httpStatusCode === 404 ||
    candidate.name === 'NotFound' ||
    candidate.name === 'NoSuchKey' ||
    candidate.Code === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.code === 'NotFound' ||
    candidate.code === 'NoSuchKey'
  );
}

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (!body) {
    throw new Error('S3 object body is empty');
  }
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  const transformable = body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof transformable.transformToByteArray === 'function') {
    return Buffer.from(await transformable.transformToByteArray());
  }
  if (typeof (body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function') {
    const chunks: Uint8Array[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  }
  throw new Error('Unsupported S3 object body type');
}

export class S3StorageAdapter implements StorageAdapter, OnApplicationShutdown {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly region: string;
  private readonly endpoint?: string;
  private readonly forcePathStyle: boolean;

  constructor(options: S3StorageAdapterOptions, client?: S3Client) {
    if (!options.region || !options.bucket) {
      throw new Error('S3 storage requires S3_REGION and S3_BUCKET');
    }
    this.bucket = options.bucket;
    this.region = options.region;
    this.endpoint = options.endpoint;
    this.forcePathStyle = Boolean(options.forcePathStyle);
    this.client =
      client ??
      new S3Client({
        region: options.region,
        ...(options.endpoint ? { endpoint: options.endpoint } : {}),
        ...(options.forcePathStyle ? { forcePathStyle: true } : {}),
        ...(options.accessKeyId && options.secretAccessKey
          ? {
              credentials: {
                accessKeyId: options.accessKeyId,
                secretAccessKey: options.secretAccessKey,
              },
            }
          : {}),
      });
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const key = assertSafeStorageKey(input.key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: input.data,
        ContentType: input.contentType,
        ServerSideEncryption: 'AES256',
      }),
    );
    return { key, sizeBytes: input.data.byteLength };
  }

  async getObject(key: string): Promise<Buffer> {
    const safeKey = assertSafeStorageKey(key);
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      }),
    );
    return bodyToBuffer(response.Body);
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = assertSafeStorageKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        }),
      );
      return true;
    } catch (error) {
      if (isNotFoundError(error)) return false;
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = assertSafeStorageKey(key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      }),
    );
  }

  async getPresignedUploadUrl(input: PresignUploadInput): Promise<PresignedUrlResult> {
    const safeKey = assertSafeStorageKey(input.key);
    const expiresInSeconds = Math.min(Math.max(input.expiresInSeconds ?? 300, 60), 900);
    const url = await this.presignUrl('PUT', safeKey, expiresInSeconds, input.contentType);
    return { url, key: safeKey, expiresInSeconds };
  }

  async getPresignedDownloadUrl(
    key: string,
    expiresInSeconds = 300,
  ): Promise<PresignedUrlResult> {
    const safeKey = assertSafeStorageKey(key);
    const ttl = Math.min(Math.max(expiresInSeconds, 60), 900);
    const url = await this.presignUrl('GET', safeKey, ttl);
    return { url, key: safeKey, expiresInSeconds: ttl };
  }

  private async presignUrl(
    method: 'PUT' | 'GET',
    safeKey: string,
    expiresInSeconds: number,
    contentType?: string,
  ): Promise<string> {
    const credentials = await this.client.config.credentials();
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${this.region}/s3/aws4_request`;

    const baseUrl = this.endpoint
      ? new URL(this.endpoint)
      : new URL(`https://s3.${this.region}.amazonaws.com`);
    const encodePath = (segment: string) =>
      segment
        .split('/')
        .map((part) => encodeURIComponent(part))
        .join('/');

    let host = baseUrl.host;
    let canonicalUri: string;
    const basePath = baseUrl.pathname.replace(/\/+$/, '');
    if (this.forcePathStyle || this.endpoint) {
      canonicalUri = `${basePath}/${encodeURIComponent(this.bucket)}/${encodePath(safeKey)}`;
    } else {
      host = `${this.bucket}.${baseUrl.host}`;
      canonicalUri = `/${encodePath(safeKey)}`;
    }

    const signedHeadersList = ['host'];
    if (method === 'PUT' && contentType) {
      signedHeadersList.unshift('content-type');
    }
    const signedHeaders = signedHeadersList.join(';');

    const queryEntries: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${credentials.accessKeyId}/${scope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(expiresInSeconds)],
      ['X-Amz-SignedHeaders', signedHeaders],
    ];
    if (credentials.sessionToken) {
      queryEntries.push(['X-Amz-Security-Token', credentials.sessionToken]);
    }
    queryEntries.sort(([a], [b]) => a.localeCompare(b));
    const canonicalQuery = queryEntries
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');

    const canonicalHeaders =
      (method === 'PUT' && contentType ? `content-type:${contentType}\n` : '') +
      `host:${host}\n`;

    const canonicalRequest = [
      method,
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const hashedRequest = crypto
      .createHash('sha256')
      .update(canonicalRequest)
      .digest('hex');
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      hashedRequest,
    ].join('\n');

    const hmac = (key: Buffer | string, data: string) =>
      crypto.createHmac('sha256', key).update(data).digest();
    const kDate = hmac(`AWS4${credentials.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, this.region);
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto
      .createHmac('sha256', kSigning)
      .update(stringToSign)
      .digest('hex');

    return `${baseUrl.protocol}//${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  onApplicationShutdown(): void {
    this.client.destroy();
  }
}
