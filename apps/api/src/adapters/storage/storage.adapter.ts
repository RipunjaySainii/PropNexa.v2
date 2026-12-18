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

export interface StorageAdapter {
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObject(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  deleteObject(key: string): Promise<void>;
}
