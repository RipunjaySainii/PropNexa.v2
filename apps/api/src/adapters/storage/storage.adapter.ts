export const STORAGE_ADAPTER = Symbol('STORAGE_ADAPTER');

export interface PutObjectInput {
  key: string;
  data: Buffer;
  contentType: string;
}

export interface PutObjectResult {
  key: string;
  sizeBytes: number;
}

export interface PresignUploadInput {
  key: string;
  contentType: string;
  expiresInSeconds?: number;
}

export interface PresignedUrlResult {
  url: string;
  key: string;
  expiresInSeconds: number;
}

export interface StorageAdapter {
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObject(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  deleteObject(key: string): Promise<void>;
  getPresignedUploadUrl?(input: PresignUploadInput): Promise<PresignedUrlResult>;
  getPresignedDownloadUrl?(key: string, expiresInSeconds?: number): Promise<PresignedUrlResult>;
}
